// set_joint {kind}: what a joint IS, where that explains an overlap. A jaw's back end turns inside the cheeks and an eyelid
// slides over its eyeball, so check called every mouth and eye that works a clash, and the way out was allow_overlap with
// '*' on everything near it, which hid the real clashes too. A kind excuses the pairs that belong to that joint, and only those:
//   mouth   the jaw and all it carries (tongue, lower teeth) with the head it hangs from (the nearest bone above it that
//           carries parts), and with each other. The neck, the eyes, the chest and the paws stay under test.
//   lid     the lid with the head, and with what it lies on or next to at rest: its eyeball, iris and the other lid.
import { neighbourOverlaps } from './facet.js';

export const JOINT_KINDS = ['mouth', 'lid'];
const MOUTH = /(^|[_.\-])(jaw|mandible|mouth|maw|beak|bill)/i, LID = /(eye_?lid|(^|[_.\-])lid)/i, FACE = /(head|face|skull|eye|stalk)/i;

function boxes(bones, parts) {
  const box = new Map(), known = new Set(bones.map((b) => b.name));
  for (const p of parts) {
    const b = p.rigid && p.rigid !== 'segmented' ? p.rigid : p.bone?.name || p.bone;
    if (!b || !known.has(b)) continue;
    let e = box.get(b);
    if (!e) box.set(b, (e = { lo: [Infinity, Infinity, Infinity], hi: [-Infinity, -Infinity, -Infinity] }));
    for (let i = 0; i < p.positions.length; i += 3) for (let k = 0; k < 3; k++) { const v = p.positions[i + k]; if (v < e.lo[k]) e.lo[k] = v; if (v > e.hi[k]) e.hi[k] = v; }
  }
  return box;
}

// -> allow_overlap entries {a, b, aBone, bBone, why, auto} of the joints that have a kind. parts: built parts (rigid)
export function kindOverlaps(bones, parts) {
  const jobs = bones.filter((b) => JOINT_KINDS.includes(b.joint?.kind));
  if (!jobs.length) return [];
  const byName = new Map(bones.map((b) => [b.name, b])), box = boxes(bones, parts), out = [], seen = new Set();
  const push = (a, b, why) => { const k = [a, b].sort().join('|'); if (a === b || seen.has(k) || !box.has(a) || !box.has(b)) return; seen.add(k); out.push({ a, b, aBone: true, bBone: true, why, auto: true }); };
  const isUnder = (b, top) => { for (let x = b; x; x = byName.get(x.parent)) if (x === top) return true; return false; };
  const geoUp = (b) => { let x = byName.get(b.parent); while (x && !box.has(x.name)) x = byName.get(x.parent); return x || null; };
  for (const j of jobs) {
    const mine = bones.filter((b) => box.has(b.name) && isUnder(b, j)), head = geoUp(j), why = `auto: ${j.joint.kind} '${j.name}'`;
    for (const m of mine) { if (head) push(m.name, head.name, why); for (const n of mine) push(m.name, n.name, why); }
    if (j.joint.kind !== 'lid' || !mine.length) continue;
    // what lies on or next to the lid at rest, among the parts that share its bone's parent (or hang from its eyeball)
    const L = box.get(mine[0].name), pad = Math.max(...L.hi.map((v, k) => v - L.lo[k])) * 0.35, near = (B) => [0, 1, 2].every((k) => L.lo[k] - pad <= B.hi[k] && B.lo[k] <= L.hi[k] + pad);
    const roof = byName.get(j.parent), over = roof && geoUp(roof);
    for (const b of bones) {
      if (!box.has(b.name) || mine.includes(b) || !roof || !(isUnder(b, roof) || b === over) || !near(box.get(b.name))) continue;
      let k = b; while (k && k.joint?.kind !== 'mouth') k = byName.get(k.parent); // (a tongue under a drooping lid is no eye)
      if (!k) for (const m of mine) push(m.name, b.name, why);
    }
  }
  return out;
}

// every overlap check allows without a declaration: neighbouring bones (settings.overlapNeighbours) and the joint kinds
export const autoOverlaps = (state, bones, parts) => [...((state.settings.overlapNeighbours ?? state.settings.style === 'faceted') ? neighbourOverlaps(bones, parts) : []), ...kindOverlaps(bones, parts)];

// A clash between bones a and b that a kind would excuse: the set_joint op that says so, or null. Judged by the bone's name or
// role, and only where the pair really belongs to that joint.
export function kindFix(bones, parts, a, b) {
  const byName = new Map(bones.map((x) => [x.name, x]));
  for (const from of [a, b]) for (let j = byName.get(from); j; j = byName.get(j.parent)) {
    const t = j.joint?.type || 'free';
    if (j.joint?.kind || !['hinge', 'ball', 'free'].includes(t)) continue;
    const kind = MOUTH.test(j.name) || /^(jaw|mandible)$/.test(j.role || '') ? 'mouth' : LID.test(j.name) && (FACE.test(j.name) || FACE.test(j.parent || '')) ? 'lid' : null;
    if (!kind) continue;
    const as = bones.map((x) => (x === j ? { ...x, joint: { ...(x.joint || {}), kind } } : x));
    if (!kindOverlaps(as, parts).some((q) => (q.a === a && q.b === b) || (q.a === b && q.b === a))) continue;
    const { type, ...rest } = j.joint || {};
    return { op: 'set_joint', bone: j.name, type: type || 'ball', ...rest, kind }; // (ball: a free bone keeps its [x,y,z] keys)
  }
  return null;
}
export const kindSay = (f) => `If this is a ${f.kind === 'mouth' ? 'jaw turning inside its cheeks' : 'lid sliding over its eye'}, say so with the fix (set_joint kind:'${f.kind}'): it excuses what belongs to that joint and leaves everything else under test, where allow_overlap with '*' hides real clashes.`;
