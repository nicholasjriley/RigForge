// Rings turned the wrong way (check code 'ring-turned'). A torus lies flat, facing up, until it is turned, and a wrong turn
// looks like any other number: tyres lay flat round their upright spokes and steering rims stood across their columns in a
// kit that scored 100. Two things give a ring away: the hinge it sits on, and the rod or drum it goes round.
import { DEG, r4, dot, norm, sub, dist, len, add, scale, quatFromEuler, quatRotate, ringFacing } from './math.js';
import { axisOf } from './rig.js';

const off = (a, b) => Math.acos(Math.min(1, Math.abs(dot(norm(a), norm(b))))) / DEG;

// where a solid's corners are, roughly (for: does anything on this wheel reach out to its tyre?)
function corners(csg, at, out = []) {
  const p = csg?.prim;
  if (!p) { for (const c of Object.values(csg || {})[0] || []) corners(c, at, out); return out; }
  if (p.kind === 'torus' || p.pose != null) return out;
  try {
    if (p.from != null && p.to != null) {
      const a = at(p.from), b = at(p.to), d = norm(sub(b, a)), u = norm(Math.abs(d[1]) < 0.9 ? [d[2], 0, -d[0]] : [0, d[2], -d[1]]), w = quatRotate([d[0] * Math.SQRT1_2, d[1] * Math.SQRT1_2, d[2] * Math.SQRT1_2, Math.SQRT1_2], u);
      const r = p.kind === 'revolve' ? Math.max(...p.profile.map((q) => q[0])) : p.radius || 0;
      for (const e of [a, b, scale(add(a, b), 0.5)]) for (const k of [u, w]) for (const g of [r, -r]) out.push(add(e, scale(k, g)));
    } else if (p.points) for (const q of p.points) out.push(at(q));
    else if (p.center != null) {
      const c = at(p.center), q = quatFromEuler(p.rotation || [0, 0, 0]);
      if (p.size) for (const x of [-0.5, 0, 0.5]) for (const y of [-0.5, 0, 0.5]) for (const z of [-0.5, 0, 0.5]) out.push(add(c, quatRotate(q, [p.size[0] * x, p.size[1] * y, p.size[2] * z])));
      else if (p.profile) for (const [x, y] of p.profile) out.push(add(c, quatRotate(q, [x, y, 0])));
    }
  } catch { /* a ref that does not resolve: said elsewhere */ }
  return out;
}

// solids: state.solids; bones: with joint and head; at(ref): a point's position
// -> [{name, by: 'hinge' | 'wobble' | 'round' | 'spin', of, off (degrees), want: [x,y,z], prim}]
export function turnedRings(solids, bones, at) {
  const rings = solids.filter((s) => s.csg?.prim?.kind === 'torus' && !s.csg.prim.pattern && s.csg.prim.pose == null), out = [];
  if (!rings.length) return out;
  const byN = new Map(bones.map((b) => [b.name, b])), rods = [], reach = new Map();
  for (const s of solids) {
    const p = s.csg?.prim; if (!p || p.pattern || p.pose != null || !['cylinder', 'cone', 'revolve'].includes(p.kind)) continue;
    try {
      const a = at(p.from), b = at(p.to), L = dist(a, b); if (!(L > 1e-6)) continue;
      const r = p.kind === 'revolve' ? Math.max(...p.profile.map((q) => q[0])) : Math.max(p.radius, p.kind === 'cylinder' ? p.tipRadius || 0 : 0);
      rods.push({ s, a, L, r, d: scale(sub(b, a), 1 / L) });
    } catch { /* the same */ }
  }
  const on = (bone) => { if (!reach.has(bone)) reach.set(bone, solids.filter((s) => s.bone === bone).flatMap((s) => corners(s.csg, at))); return reach.get(bone); };
  for (const s of rings) {
    const p = s.csg.prim, rot = p.rotation || [0, 0, 0], n = ringFacing(rot), b = byN.get(s.bone), R = p.radius + p.thickness, arc = p.degrees != null && p.degrees < 360;
    let c; try { c = at(p.center); } catch { continue; }
    // 1. a wheel: the ring's middle is on the hinge, and spokes or a disc on the same bone reach out to it, square to the
    //    hinge but out of the ring's own plane (a key's bow, a chain link or a coil on a hinge has nothing of the sort,
    //    and the rim of a coin that spins on its edge lies in the plane of the coin: those may face any way)
    if (b?.joint?.type === 'hinge' && b.head) {
      const ax = axisOf(b), v = sub(c, b.head), o = off(n, ax);
      if (o > 8 && len(sub(v, scale(ax, dot(v, ax)))) < p.radius * 0.15) {
        const spokes = on(s.bone).filter((q) => { const w = sub(q, c), t = dot(w, ax), r = len(sub(w, scale(ax, t))); return Math.abs(t) < R * 0.75 && r > R * 0.65 && r < R * 1.15; });
        const across = spokes.some((q) => { const w = sub(q, c); return Math.abs(dot(w, n)) > len(w) * Math.sin(o * DEG) * 0.6; });
        // (spokes and ring tilted together against the hinge: the wheel is whole, and wobbles as it turns)
        if (across || (spokes.length && o < 60)) { out.push({ name: s.name, by: across ? 'hinge' : 'wobble', of: b.name, off: o, want: across ? ax : n, prim: p }); continue; }
      }
    }
    // 2. a turn about y after one about x: it spins the ring in its own plane, so it faces where it would without it
    //    (an arc's gap does move; a flat ring's y is most often the yaw of the thing it lies on, and harmless)
    if (!arc && Math.abs(rot[2]) < 0.01) { // (180 there comes from a rotation that was worked out, not typed)
      const x = rot[0] * DEG, y = rot[1] * DEG, want = [Math.sin(x) * Math.sin(y), Math.cos(x), Math.sin(x) * Math.cos(y)], o = off(n, want);
      if (o > 12) { out.push({ name: s.name, by: 'spin', of: null, off: o, want, prim: p }); continue; }
    }
    // 3. the rod or drum it goes round: its middle on that one's line, between the ends, touching it all round
    //    (a lamp's yoke, or a handle over a pail, stands clear of what it holds and may face any way)
    let best = null;
    for (const q of rods) {
      if ((q.s.bone || null) !== (s.bone || null)) continue;
      const v = sub(c, q.a), t = dot(v, q.d); if (t < -p.thickness || t > q.L + p.thickness) continue;
      if (len(sub(v, scale(q.d, t))) > p.radius * 0.1 || q.r < p.radius - p.thickness * 1.6 || q.r > R * 1.05) continue;
      const o = off(n, q.d); if (!best || o < best.off) best = { name: s.name, by: 'round', of: q.s.name, off: o, want: q.d, prim: p };
    }
    if (best && best.off > 30 && !arc) out.push(best);
  }
  return out;
}

const AX = { '1,0,0': 'x', '0,1,0': 'y', '0,0,1': 'z' };
// a direction as the ops take it: an axis letter, or [x, y, z]. (A ring faces both ways, so the sign is dropped.)
const dir = (v) => { const s = v.find((x) => Math.abs(x) > 1e-3) < 0 ? -1 : 1, q = v.map((x) => +(x * s).toFixed(3) + 0); return AX[q.join()] || q; };

// -> {msg, fix} for check, or null
export function ringReport(solids, bones, at) {
  const L = turnedRings(solids, bones, at); if (!L.length) return null;
  const how = (q) => ({
    hinge: `lies ${Math.round(q.off)} degrees off square to its hinge '${q.of}', across the spokes or disc it belongs round`,
    wobble: `and its spokes stand ${Math.round(q.off)} degrees off square to their hinge '${q.of}', so the wheel wobbles as it turns: set_joint axis ${JSON.stringify(dir(q.want))} there`,
    round: `stands ${Math.round(q.off)} degrees off the way '${q.of}' runs, which it goes round`,
    spin: `has rotation ${JSON.stringify(q.prim.rotation.map(r4))}, where the y turn only spins it in its own plane`,
  }[q.by]);
  const one = (q) => `'${q.name}' ${how(q)}${q.by === 'wobble' ? '' : ` (facing ${JSON.stringify(dir(q.want))}?)`}`, first = L.find((q) => q.by !== 'wobble' && !(q.prim.degrees < 360)); // (an arc's gap would move too: no ready op)
  // the same fault on many rings (a chain) is said once
  const seen = new Set(), some = L.filter((q) => { const k = `${q.by}|${q.of}|${q.prim.rotation}`; return !seen.has(k) && seen.add(k); }).slice(0, 5);
  return {
    msg: `${L.length} ring${L.length > 1 ? 's' : ''} turned the wrong way: ${some.map(one).join('; ')}${L.length > some.length ? `; +${L.length - some.length} more like ${some.length > 1 ? 'these' : 'it'} (${L.filter((q) => !some.includes(q)).slice(0, 6).map((q) => q.name).join(', ')}${L.length - some.length > 6 ? ', ...' : ''})` : ''}. ${first ? "A torus lies flat until it is turned: say which way it faces with facing ('x' = a tyre seen from the side, 'z' = a ring seen from the front) in place of rotation. " : ''}(Meant so, a gimbal say? Leave it.)`,
    ...(first ? { fix: { op: 'edit_solid', name: first.name, set: { facing: dir(first.want) } } } : {}),
  };
}
