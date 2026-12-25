// A horn, a blade, a hoop or a hose made of straight solids laid end to end round a curve: every joint shows as a step or
// a notch. One add_solid kind 'tube' is the same curve in one skin (core/tube.js). check reports these as segmented-curve.
import { add, sub, scale, dot, norm, len, dist } from './math.js';
const DEG = 180 / Math.PI, mean = (L) => scale(L.reduce(add), 1 / L.length);

// solids: state.solids; at(ref): a point's position. -> [{names, points, radii (cylinders and cones only), closed, turn (degrees), solid}]
export function segmentedCurves(solids, at) {
  const by = new Map(), out = [];
  for (const s of solids) {
    const p = s.csg?.prim; if (!p || p.pattern || p.pose != null || s.lamp || s.bones) continue; let q = null;
    try {
      if ((p.kind === 'cylinder' || p.kind === 'cone') && p.from != null && p.to != null) q = { ends: [at(p.from), at(p.to)], r: [p.radius, p.kind === 'cone' ? p.tipRadius || 0 : p.tipRadius || p.radius] };
      else if (p.kind === 'hull' && p.points?.length >= 5 && !p.sections && !p.radius) q = { pts: p.points.map(at) };
    } catch { continue; }
    if (!q) continue; q.s = s; q.c = q.ends ? mean(q.ends) : mean(q.pts); q.size = q.ends ? dist(...q.ends) : 2 * Math.max(...q.pts.map((a) => dist(a, q.c)));
    if (q.ends && q.size < 0.7 * Math.max(...q.r)) continue; // (a disc, a ring of a barrel)
    const k = `${q.ends ? 'c' : 'h'}|${s.bone}|${s.material}`; for (const e of [k, `${k}|${s.color}`]) { if (!by.has(e)) by.set(e, []); by.get(e).push(q); } // (a blade: its edge strip has its own colour, beside the body's)
  }
  // where two pieces meet: the shared end of two rods, the shared corners of two hulls
  const meet = (a, b) => {
    if (dist(a.c, b.c) > (a.size + b.size) * 0.62) return null;
    if (a.ends) { for (const i of [0, 1]) for (const j of [0, 1]) { const R = Math.max(a.r[i], b.r[j]), q = Math.min(a.r[i], b.r[j]); if (q > 0.5 * R && dist(a.ends[i], b.ends[j]) < 0.8 * R) return { p: scale(add(a.ends[i], b.ends[j]), 0.5), r: R, i, j }; } return null; }
    const tol = 0.12 * Math.min(a.size, b.size), on = a.pts.filter((p) => b.pts.some((q) => dist(p, q) < tol)); return on.length >= 3 && on.length < a.pts.length ? { p: mean(on) } : null;
  };
  for (const L of by.values()) {
    if (L.length < 3 || L.length > 400) continue;
    const nb = L.map(() => []); for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) { const m = meet(L[i], L[j]); if (m) { nb[i].push({ to: j, ...m }); nb[j].push({ to: i, ...m, i: m.j, j: m.i }); } }
    const seen = new Set();
    for (const loop of [false, true]) for (let i = 0; i < L.length; i++) {
      if (seen.has(i) || (loop ? nb[i].length !== 2 : nb[i].length !== 1)) continue;
      const run = [i], joints = []; let cur = i, from = -1, ok = true, closed = false; seen.add(i);
      for (;;) { const e = nb[cur].find((q) => q.to !== from); if (!e || nb[cur].length > 2) { ok = nb[cur].length <= 2; break; } if (e.to === i) { closed = true; joints.push(e); break; } if (seen.has(e.to)) { ok = false; break; } joints.push(e); from = cur; cur = e.to; seen.add(cur); run.push(cur); }
      if (!ok || run.length < (L[i].ends ? 3 : 4)) continue;
      const far = (q, p) => (q.ends ? q.ends[dist(q.ends[0], p) > dist(q.ends[1], p) ? 0 : 1] : add(q.c, sub(q.c, p))), rim = (q, p) => (q.ends ? q.r[dist(q.ends[0], p) > dist(q.ends[1], p) ? 0 : 1] : null);
      const pts = closed ? joints.map((e) => e.p) : [far(L[run[0]], joints[0].p), ...joints.map((e) => e.p), far(L[cur], joints.at(-1).p)];
      const d = pts.map((p, k) => (k || closed ? norm(sub(p, pts[(k + pts.length - 1) % pts.length])) : null)).filter(Boolean), turns = d.map((v, k) => (k || closed ? Math.acos(Math.max(-1, Math.min(1, dot(v, d[(k + d.length - 1) % d.length])))) * DEG : null)).filter((v) => v != null), turn = turns.reduce((a, b) => a + b, 0);
      if (turn < 30 || Math.max(...turns) > 62 || turns.filter((t) => t > 4).length < Math.max(2, turns.length * 0.6)) continue; // (straight rows, square corners and zigzags are meant)
      if (!closed && len(sub(pts.at(-1), pts[0])) < 1e-6) continue;
      out.push({ names: run.map((k) => L[k].s.name), points: pts, radii: L[i].ends ? (closed ? joints.map((e) => e.r) : [rim(L[run[0]], joints[0].p), ...joints.map((e) => e.r), rim(L[cur], joints.at(-1).p)]) : null, closed, turn: Math.round(turn), solid: L[i].s });
    }
  }
  out.sort((a, b) => b.names.length - a.names.length); const told = new Set();
  return out.filter((q) => (q.names.some((n) => told.has(n)) ? false : (q.names.forEach((n) => told.add(n)), true)));
}

const r4 = (x) => Math.round(x * 1e4) / 1e4;
// -> {msg, fix} for check, or null
export function segmentedReport(solids, at) {
  const L = segmentedCurves(solids, at); if (!L.length) return null;
  const c = L.find((q) => q.radii) || L[0], stem = (n) => n.replace(/[_\-.]?\d+(\.[LR])?$/, '$1') || n; let name = stem(c.names[0]); if (solids.some((s) => s.name === name)) name = name.replace(/(\.[LR])?$/, '_curve$1');
  const fix = { op: 'add_solid', name, kind: 'tube', points: c.points.map((p) => p.map(r4)), ...(c.radii ? { radii: c.radii.map(r4) } : {}), ...(c.closed ? { closed: true } : {}), ...(c.solid.color != null ? { color: c.solid.color } : {}), ...(c.solid.material ? { material: c.solid.material } : {}), ...(c.solid.bone ? { bone: c.solid.bone } : {}) };
  const list = L.slice(0, 5).map((q) => `${q.names.slice(0, 3).join(', ')}${q.names.length > 3 ? ` .. ${q.names.at(-1)}` : ''} (${q.names.length} pieces, ${q.closed ? 'a ring' : `${q.turn} deg of curve`})`).join('; ');
  return { msg: `${list}${L.length > 5 ? ` +${L.length - 5} more` : ''}: ${L.length > 1 ? 'curves' : 'a curve'} built of straight solids end to end, so each joint shows as a step or a notch. One add_solid kind 'tube' makes it a single smooth skin: remove_solid the pieces, then ${c.radii ? 'the op below' : `kind 'tube' along points ${JSON.stringify(fix.points)} with profile 'blade' (a cutting edge), 'strap' (flat) or your own outline, and radii [half the thickness, width] at each point`}. (Meant to look built from blocks? Leave it.)`, ...(c.radii ? { fix } : {}) };
}
