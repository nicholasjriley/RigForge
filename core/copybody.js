// copy_body: another one of a finished body, its rig and all its clips: a flock of penguins on one skeleton, a second head on
// the same neck, a row of candles, three bees round a hive. It took a script that typed every op again under other names.
//   What is copied: the bones under `from` (effect bones and switchable lamps too), joints with their limits and their links
//   to one another (gears, interlocks, conditional limits), pistons and aims wholly inside the copy, springs, the
//   solids and flesh on them, paint, weight edits, marks, sockets, allow_overlap rules, mesh settings; and in every clip
//   the motion of those bones as it plays (IK, procedural walks, gestures solved), a little later when `delay` says so.
//   Placed by move / turn / scale about the point on the floor under the first bone.
// The motion is baked keys: the copy needs no IK targets of its own, so its feet do what the original's do, there.
// (No import of ops.js: ops imports this file.)
import { copyFace } from './faces.js';
import { add, sub, scale, closestName, quatMul, quatInv, quatRotate, quatFromEuler, dist, lerp } from './math.js';
import { quatToEuler, axisOf } from './rig.js';
import { clipSampler, worldPose } from './anim.js';
import { tubeFront } from './tube.js';
import { ringHullPoints } from './facet.js';
import { scaleDims, refBone, resolveRef } from './include.js';
import { recolorWeb } from './membrane.js';

const r5 = (x) => Math.round(x * 1e5) / 1e5, r7 = (x) => Math.round(x * 1e7) / 1e7;
const AX = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1], '-x': [-1, 0, 0], '-y': [0, -1, 0], '-z': [0, 0, -1] };
const DIRECTED = ['box', 'ellipsoid', 'torus', 'extrude', 'text']; // (kinds that lie along the axes until they are turned)
const glob = (g) => new RegExp(`^${String(g).replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')}$`);
const primsIn = (n, out = []) => { if (n.prim) out.push(n.prim); else for (const c of Object.values(n)[0]) primsIn(c, out); return out; };

function copyBody(state, p, parseColor) {
  if (state.person) throw new Error("copy_body: an add_person body is the model itself and is not copied: make a second doc with another seed and place both in the scene");
  const by = new Map(state.bones.map((b) => [b.name, b])), as = p.as;
  if (!/^[A-Za-z][\w-]*$/.test(as)) throw new Error(`copy_body.as: '${as}': letters, digits, _ and - only, starting with a letter (it goes in front of every name: ${'b2'}_head)`);
  for (const n of [...p.from, ...(p.parent ? [p.parent] : [])]) if (!by.has(n)) { const h = closestName(n, [...by.keys()]); throw new Error(`copy_body: no bone '${n}'${h ? `; did you mean '${h}'?` : ''}`); }
  if (!(p.scale > 0)) throw new Error('copy_body.scale: above 0');
  if (!(p.delay >= 0)) throw new Error('copy_body.delay: seconds, 0 or more');
  const set = new Set();
  for (const b of state.bones) for (let x = b; x; x = by.get(x.parent)) if (p.from.includes(x.name)) { set.add(b.name); break; }
  const nm = (n) => `${as}_${n}`, notes = [];
  const taken = [...set].map(nm).find((n) => by.has(n)); if (taken) throw new Error(`copy_body: there is already a bone '${taken}': pass another "as"`);
  if (p.parent && set.has(p.parent)) throw new Error(`copy_body.parent: '${p.parent}' is part of what is copied`);

  // ---- where a point goes
  const k = p.scale, turn = ((p.turn % 360) + 360) % 360, Y = quatFromEuler([0, turn, 0]), Yi = quatInv(Y), move = p.move || [0, 0, 0];
  if (!turn && k === 1 && !move.some(Boolean) && !p.parent) notes.push('no move, turn or scale: the copy lies exactly in the original');
  const root0 = by.get(p.from[0]).head, pivot = p.parent || by.get(p.from[0]).parent ? root0 : [root0[0], 0, root0[2]];
  const vec = (v) => (turn ? quatRotate(Y, v) : v), turnVec = (v) => vec(v).map(r5), T = (q) => add(add(pivot, scale(vec(sub(q, pivot)), k)), move);
  const pt = (a) => {
    if (typeof a === 'string') return set.has(refBone(a)) ? nm(a) : T(resolveRef(by, a)).map(r5);
    if (a && typeof a === 'object' && !Array.isArray(a)) {
      const inner = pt(a.at), off = scale(vec(a.offset || [0, 0, 0]), k).map(r5);
      return typeof inner === 'string' ? { at: inner, offset: off } : Array.isArray(inner) ? add(inner, off).map(r5) : { at: inner.at, offset: add(inner.offset, off).map(r5) };
    }
    return T(a).map(r5);
  };
  const euler = (e) => (turn ? quatToEuler(quatMul(Y, quatFromEuler(e || [0, 0, 0]))).map((v) => Math.round(v * 1000) / 1000) : e);
  const nearest = (q) => { let best = null, bd = Infinity; for (const b of state.bones) { if (b.control) continue; const ab = sub(b.tail, b.head), l = ab[0] ** 2 + ab[1] ** 2 + ab[2] ** 2 || 1e-12, d = sub(q, b.head), t = Math.max(0, Math.min(1, (d[0] * ab[0] + d[1] * ab[1] + d[2] * ab[2]) / l)), e = dist(q, lerp(b.head, b.tail, t)); if (e < bd - 1e-9) { bd = e; best = b.name; } } return best; };

  // ---- colours and materials
  const same = (c) => { try { return JSON.stringify(parseColor(c)); } catch { return c; } }, swaps = new Map(Object.entries(p.recolor || {}).map(([a, b]) => { parseColor(b); return [same(a), b]; })), usedSwaps = new Set();
  const color = (c) => { if (c == null || !swaps.size) return c; const s = same(c); if (!swaps.has(s)) return c; usedSwaps.add(s); return swaps.get(s); };
  const mat = (m) => { const to = m != null ? p.materials?.[m] : null; return to ?? m; };
  const dress = (o) => { for (const f of ['color', 'lining', 'tipColor', 'edgeColor', 'emissive']) if (o[f] != null) o[f] = color(o[f]); for (const f of ['sideColors', 'colors']) if (o[f]) o[f] = o[f].map(color); for (const f of ['material', 'liningMaterial']) if (o[f] != null) o[f] = mat(o[f]); if (o.look) { o.look = { ...o.look }; dress(o.look); } };

  // ---- bones
  // links between joints (gears, conditional limits, interlocks) go to the copies of the joints they name; one that is not
  // copied is still the one meant. Degrees stay, metres are scaled. The copied clips hold the solved motion already, so a
  // 'solved:<bone>' in their disable list keeps the solver from moving such a joint a second time (core/rig.js).
  const linked = [], left = [], unit = (n) => (set.has(n) && by.get(n).joint?.type === 'slide' ? k : 1), to = (n) => (set.has(n) ? nm(n) : n);
  const relink = (b, c) => {
    const j = c.joint, u = unit(b.name);
    if (j.follow) { const f = j.follow, l = unit(f.bone); j.follow = { ...f, bone: to(f.bone), ratio: (f.ratio ?? 1) * u / l, offset: (f.offset ?? 0) * u, ...(f.curve ? { curve: f.curve.map(([x, y]) => [x * l, y * u]) } : {}) }; }
    if (j.when) j.when = j.when.map((w) => { const l = unit(w.bone), o = { ...w, bone: to(w.bone) }; for (const f of ['above', 'below']) if (o[f] != null) o[f] *= l; for (const f of ['min', 'max']) if (o[f] != null) o[f] *= u; return o; });
    if (j.interlock) j.interlock = Object.fromEntries(Object.entries(j.interlock).map(([n, v]) => [to(n), v * unit(n)]));
    if (j.period != null) j.period *= u;
    if (j.follow || j.when) linked.push(`solved:${c.name}`);
  };
  const bones = [];
  for (const b of state.bones) if (set.has(b.name)) {
    const c = structuredClone(b);
    // a piston or an aim wholly inside the copy works there too; IK and tracks are solved in the original, the copy plays the result
    const live = b.aim && [...b.aim.chain, b.aim.target].every((n) => set.has(n));
    for (const f of ['ik', 'track', ...(live ? [] : ['aim']), ...(live && b.piston && set.has(b.piston.rod) ? [] : ['piston'])]) { if (c[f]?.name) left.push(c[f].name); delete c[f]; }
    if (live) { c.aim = { ...c.aim, name: nm(b.aim.name), chain: b.aim.chain.map(nm), target: nm(b.aim.target), ...(b.aim.axis ? { axis: turnVec(b.aim.axis) } : {}) }; linked.push(c.aim.name); }
    if (b.fan) { const f = c.fan = structuredClone(b.fan), to1 = (n) => (n != null && set.has(n) ? nm(n) : n); f.arm = f.arm.map(to1); f.body = f.body != null && set.has(f.body) ? nm(f.body) : p.parent ?? f.body; if (turn) for (const v of ['n', 'n2', 'trail', 'hand']) if (f[v]) f[v] = turnVec(f[v]); linked.push(`solved:${nm(b.name)}`); } // (feathers: the copied clips hold their solved motion, new ones solve it)
    if (c.piston) { c.piston = { ...c.piston, rod: nm(b.piston.rod) }; for (const f of ['cylLength', 'rodLength']) if (c.piston[f] != null) c.piston[f] *= k; }
    if (turn) c.turned = true; // (check: a turned body is not mirrored about x)
    c.copyOf = b.name; c.name = nm(b.name); c.head = T(b.head); c.tail = T(b.tail);
    c.parent = p.from.includes(b.name) && !(b.parent && set.has(b.parent)) ? p.parent ?? b.parent : nm(b.parent);
    if (c.joint) {
      const j = c.joint; relink(b, c);
      if (turn && j.type !== 'ball' && j.type !== 'fixed' && !/roll$/.test(j.axis || '')) j.axis = turnVec(axisOf(b));
      if (j.type === 'slide') { if (j.min > 0 || j.max < 0) { delete j.min; delete j.max; } for (const f of ['min', 'max']) if (j[f] != null) j[f] = r5(j[f] * k); }
      if (turn && j.limits) delete j.limits;
    }
    if (b.spring && typeof c.spring === 'object') for (const [f, v] of Object.entries(c.spring)) if (typeof v === 'string' && set.has(v)) c.spring[f] = nm(v);
    if (b.ropeOf) { const all = state.bones.filter((x) => x.ropeOf === b.ropeOf).every((x) => set.has(x.name)); if (!all) { delete c.rope; delete c.ropeOf; } else { c.ropeOf = nm(b.ropeOf); if (b.rope) { const q = b.rope; c.rope = { ...c.rope, name: nm(q.name), bones: q.bones.map(nm), radius: q.radius * k, to: q.to && { bone: to(q.to.bone), at: set.has(q.to.bone) ? T(q.to.at) : q.to.at }, caps: q.caps.map((v) => (set.has(v.bone) ? { bone: nm(v.bone), a: T(v.a), b: T(v.b), r: v.r * k } : v)) }; } } } // (add_rope: the copy's own chain hangs by itself)
    bones.push(c);
  }

  // ---- shapes: which are this body's, and which mesh groups are wholly its own
  const mineShape = (s) => {
    if (s.mode === 'shell') return null; // (a whole-group shape: goes with the group)
    if (s.bone) return set.has(s.bone);
    if (s.bones?.length) return s.bones.filter((b) => set.has(b)).length * 2 >= s.bones.length; // (a neck listed with the chest it grows from)
    const refs = [s.center, s.from, s.to, ...(s.via || [])].filter((a) => a != null), named = refs.map((a) => refBone(typeof a === 'object' && !Array.isArray(a) ? a.at : a));
    if (named.length && named.every(Boolean)) return named.every((n) => set.has(n));
    return refs.length ? set.has(nearest(resolveRef(by, refs[0]))) : null;
  };
  const gOf = (s) => s.group || 'body', mine = new Map(state.shapes.map((s) => [s, mineShape(s)])), whole = new Map();
  for (const s of state.shapes) { const g = gOf(s), m = mine.get(s); if (!whole.has(g)) whole.set(g, { any: false, all: true }); if (m === true) whole.get(g).any = true; else if (m === false) whole.get(g).all = false; }
  const own = (g) => whole.get(g)?.any && whole.get(g).all, shapes = [], groups = new Set(), joined = new Set();
  for (const s0 of state.shapes) {
    const g = gOf(s0), m = mine.get(s0);
    if (m === false || (m === null && !own(g))) continue;
    const s = structuredClone(s0);
    s.id = `${as}:${s0.id}`;
    if (own(g)) { s.group = nm(g); groups.add(s.group); } else joined.add(g);
    for (const f of ['center', 'from', 'to']) if (s[f] != null) s[f] = pt(s[f]);
    if (Array.isArray(s.via)) s.via = s.via.map(pt);
    if (s.bone) s.bone = nm(s.bone); if (s.bones) s.bones = s.bones.map((b) => (set.has(b) ? nm(b) : b));
    if (k !== 1) scaleDims(s, k);
    if (turn) {
      if (s.rotation || DIRECTED.includes(s.kind)) s.rotation = euler(s.rotation);
      if (s.kind === 'loft') s.front = turnVec(typeof s.front === 'string' ? AX[s.front] : s.front || [0, 0, 1]);
    }
    dress(s); shapes.push(s);
  }
  const clash = shapes.find((s) => state.shapes.some((x) => x.id === s.id)); if (clash) throw new Error(`copy_body: there is already a shape '${clash.id}': pass another "as"`);

  // ---- solids
  const solids = [], solidMap = new Map();
  for (const d0 of state.solids) {
    const on = d0.bones?.length ? d0.bones : d0.bone ? [d0.bone] : [];
    if (!on.length || !on.some((b) => set.has(b))) continue;
    if (!on.every((b) => set.has(b))) { notes.push(`solid '${d0.name}' bends along bones outside the copy (${on.filter((b) => !set.has(b)).join(', ')}) and was left out`); continue; }
    const d = structuredClone(d0);
    d.name = nm(d0.name); if (d.web) d.web = nm(d.web); solidMap.set(d0.name, d.name);
    if (state.solids.some((x) => x.name === d.name)) throw new Error(`copy_body: there is already a solid '${d.name}': pass another "as"`);
    if (d.bone) d.bone = nm(d.bone); if (d.bones) d.bones = d.bones.map(nm);
    if (d.lamp?.bone) d.lamp = { ...d.lamp, bone: nm(d.lamp.bone) };
    for (const q of primsIn(d.csg)) {
      if (q.pose != null) throw new Error(`copy_body: solid '${d0.name}' is authored in pose '${q.pose}', which belongs to the original's skeleton: author it at bind, or add it to the copy yourself`);
      if (q.sections && q.kind === 'hull') { q.points = [...(q.points || []).map((a) => resolveRef(by, a)), ...ringHullPoints(q, (a) => resolveRef(by, a))]; for (const f of ['along', 'sections', 'sides', 'front', 'phase', 'from', 'to', '_mirror']) delete q[f]; }
      const f0 = turn && q.kind === 'tube' ? q.front ?? tubeFront(q.points.slice(0, 2).map((a) => resolveRef(by, a))) : null;
      for (const f of ['center', 'from', 'to']) if (q[f] != null) q[f] = pt(q[f]);
      if (q.points) q.points = q.points.map(pt);
      if (q.pattern) { q.pattern = { ...q.pattern }; if (q.pattern.center != null) q.pattern.center = pt(q.pattern.center); if (turn && q.pattern.step) q.pattern.step = turnVec(q.pattern.step); if (turn && q.pattern.axis) q.pattern.axis = turnVec(typeof q.pattern.axis === 'string' ? AX[q.pattern.axis] : q.pattern.axis); }
      if (k !== 1) { scaleDims(q, k); if (q.kind === 'text' && q.height != null) q.height = r5(q.height * k); }
      if (f0) { const t = (f) => turnVec(typeof f === 'string' ? AX[f] : f); q.front = Array.isArray(f0) && typeof f0[0] !== 'number' ? f0.map(t) : t(f0); }
      if (turn && (q.rotation || DIRECTED.includes(q.kind))) q.rotation = euler(q.rotation);
      dress(q); if (q.kind === 'membrane' || q.kind === 'feathers' || q.kind === 'cloud') recolorWeb(q, color);
    }
    dress(d); solids.push(d);
  }
  if (!shapes.length && !solids.length) throw new Error(`copy_body: nothing rides ${p.from.map((n) => `'${n}'`).join(', ')} or the bones under it: copy after the body is built`);
  for (const [a, b] of Object.entries(p.recolor || {})) if (!usedSwaps.has(same(a))) notes.push(`recolor: nothing on the copy has the colour ${a}`);

  // ---- what goes with them
  for (const e of state.weightEdits.filter((e) => e.bone && set.has(e.bone))) state.weightEdits.push({ ...structuredClone(e), bone: nm(e.bone), ...(e.center != null ? { center: pt(e.center) } : {}), ...(e.radius ? { radius: r5(e.radius * k) } : {}), ...(e.parts ? { parts: e.parts.map((g) => (own(g) ? nm(g) : solidMap.get(g) || g)) } : {}) });
  const at = (a) => { const n = refBone(typeof a === 'object' && !Array.isArray(a) ? a.at : a); return n ? set.has(n) : set.has(nearest(resolveRef(by, a))); };
  for (const m of [...(state.marks || [])]) {
    const on = solidMap.get(m.on) || (own(m.on) ? nm(m.on) : joined.has(m.on) && m.center != null && at(m.center) ? m.on : null);
    if (!on) continue;
    const c = structuredClone(m); c.id = nm(m.id); c.on = on; for (const f of ['center', 'from', 'to']) if (c[f] != null) c[f] = pt(c[f]);
    if (Array.isArray(c.points)) c.points = c.points.map(pt); if (k !== 1) scaleDims(c, k); if (turn && (c.rotation || DIRECTED.includes(c.kind))) c.rotation = euler(c.rotation); dress(c); state.marks.push(c);
  }
  for (const s of [...state.sockets]) if (set.has(s.bone)) {
    if (turn && (typeof s.up !== 'string' || typeof s.forward !== 'string' || AX[s.up] || AX[s.forward])) { const v = (d) => (AX[d] || Array.isArray(d) ? turnVec(AX[d] || d) : d); state.sockets.push({ ...structuredClone(s), name: nm(s.name), bone: nm(s.bone), ...(s.at != null ? { at: pt(s.at) } : {}), up: v(s.up), forward: v(s.forward) }); }
    else state.sockets.push({ ...structuredClone(s), name: nm(s.name), bone: nm(s.bone), ...(s.at != null ? { at: pt(s.at) } : {}) });
  }
  // allow_overlap: a name or pattern that covers copied parts covers their copies in a rule of its own
  const partsIn = [...solidMap.keys(), ...[...whole.keys()].filter(own)], rest = [...state.solids.map((s) => s.name).filter((n) => !solidMap.has(n)), ...[...whole.keys()].filter((g) => !own(g))];
  for (const o of [...(state.overlaps || [])]) {
    const side = (g, bone) => { const re = glob(g), hit = (bone ? [...set] : partsIn).some((n) => re.test(n)); return { to: hit ? nm(g) : g, hit, out: (bone ? state.bones.map((b) => b.name).filter((n) => !set.has(n)) : rest).some((n) => re.test(n)) }; };
    const A = side(o.a, o.aBone), B = side(o.b, o.bBone);
    if (!A.hit && !B.hit) continue;
    state.overlaps.push({ ...o, a: A.to, b: B.to });
    if (A.hit && B.hit && B.out) state.overlaps.push({ ...o, a: A.to }); if (A.hit && B.hit && A.out) state.overlaps.push({ ...o, b: B.to });
  }
  // (a piston's rod slides in its cylinder: known from the constraint, which the copy no longer has)
  for (const b of state.bones) if (set.has(b.name) && b.piston?.rod && set.has(b.piston.rod)) (state.overlaps ||= []).push({ a: nm(b.name), b: nm(b.piston.rod), aBone: true, bBone: true, why: 'the rod slides in its cylinder (copy_body)' });
  // (mech_audit: what counts as the structure has a copy that counts as well)
  if (Array.isArray(state.audit?.root)) { const more = state.audit.root.filter((n) => set.has(n) || solidMap.has(n) || own(n)).map(nm); if (more.length) state.audit = { ...state.audit, root: [...state.audit.root, ...more] }; }
  const S = state.settings, detail = {}, tris = {};
  // (without settings.detail the voxel is the skeleton's longest side / 90: a copy put next to it would coarsen the original,
  // and a small copy needs a finer one of its own)
  const side = (list) => { const L = list.filter((b) => !b.fx), at = (c) => L.flatMap((b) => [b.head[c], b.tail[c]]); return L.length ? Math.max(...[0, 1, 2].map((c) => Math.max(...at(c)) - Math.min(...at(c)))) : 0; };
  const was = side(state.bones), edge0 = S.detail || was / 90;
  if (!S.detail && edge0 > 0 && shapes.length && side([...state.bones, ...bones]) > was * 1.02) { S.detail = r5(edge0); notes.push(`settings.detail held at ${r5(edge0)} m, the voxel the model had without the copy`); }
  for (const [src, to] of [...[...whole.keys()].filter(own).map((g) => [g, nm(g)]), ...solidMap]) {
    const e = S.groupDetail?.[src] ?? (k !== 1 ? edge0 : null); if (e) detail[to] = r5(e * k);
    if (S.groupTris?.[src]) tris[to] = S.groupTris[src];
  }
  if (Object.keys(detail).length) S.groupDetail = { ...(S.groupDetail || {}), ...detail };
  if (Object.keys(tris).length) S.groupTris = { ...(S.groupTris || {}), ...tris };
  if (Array.isArray(S.groupTrisHard)) S.groupTrisHard = [...S.groupTrisHard, ...[...whole.keys()].filter((g) => own(g) && S.groupTrisHard.includes(g)).map(nm)];
  // maxTris is one budget for all the flesh: without more of it the copy would halve the original's triangles
  const adds = state.shapes.filter((s) => s.mode === 'add' && !S.groupTris?.[gOf(s)]), share = adds.length ? adds.filter((s) => mine.get(s) === true).length / adds.length : 0;
  const extra = Math.round((S.maxTris || 0) * share) + Object.values(tris).reduce((a, b) => a + b, 0);
  if (extra && S.maxTris) { notes.push(`settings.maxTris raised from ${S.maxTris} to ${S.maxTris + extra}, so the original keeps its triangles`); S.maxTris += extra; }
  if (left.length) notes.push(`not solved on the copy: ${left.slice(0, 6).join(', ')}${left.length > 6 ? ` and ${left.length - 6} more` : ''} (IK, look-at and tracks). The clips so far play their result; in a clip added after this op key the copy's own joints, or add_ik on ${as}_... bones`);
  // the moods of a realistic head (add_expressions) go along: points in space, so they are moved, turned and scaled like the rest
  const group = (g) => (own(g) ? nm(g) : g), faces = (state.morphs || []).filter((m) => m.face && set.has(m.face.head)).map((m) => ({ ...m, name: nm(m.name), face: copyFace(m.face, { point: (q) => T(q).map(r7), dir: (v) => vec(v).map(r7), k, name: nm, group }) }));
  for (const h of [...(state.faceTools?.keys() || [])]) if (set.has(h)) { const t = state.faceTools.get(h); state.faceTools.set(nm(h), { ...t, copyOf: h, pre: `${as}_${t.pre}`, head: nm(h), jaw: nm(t.jaw), X: vec(t.X), Y: vec(t.Y) }); }
  // what lies inside the flesh (add_insides): each organ whose nearest bone is copied gets a twin; the copy's skeleton and veins are laid by themselves
  for (const q of state.insides || []) q.organs = [...q.organs, ...q.organs.filter((o) => { const c = resolveRef(by, o.points[0]); let best = Infinity, on = null; for (const b of state.bones) { const d = [0, 1, 2].map((i) => b.tail[i] - b.head[i]), v = [0, 1, 2].map((i) => c[i] - b.head[i]), u = Math.min(1, Math.max(0, (v[0] * d[0] + v[1] * d[1] + v[2] * d[2]) / (d[0] ** 2 + d[1] ** 2 + d[2] ** 2 || 1))), l = Math.hypot(...[0, 1, 2].map((i) => v[i] - d[i] * u)); if (l < best) { best = l; on = b.name; } } return set.has(on); }).map((o) => ({ ...o, name: nm(o.name), points: o.points.map(pt), radius: o.radius.map((r) => r5(r * k)), ...(o.reach ? { reach: r5(o.reach * k) } : {}), ...(o.light ? { light: r5(o.light * k * k) } : {}) }))];
  const morphs = (state.morphs || []).length - faces.length; if (morphs) notes.push(`${morphs} morphs were not copied (blend shapes belong to the original's flesh)`);
  if ((state.hands || []).some((h) => set.has(h.name))) notes.push('hand_clip works on the original\'s hands only (its clips made before this op are copied)');
  if (joined.size) notes.push(`flesh on ${[...joined].map((g) => `'${g}'`).join(', ')} was copied into the same mesh group (the rest of that group is not part of the copy), so it blends with it`);

  // ---- the motion: every clip sampled at its own frame rate, relative to the parent, from the original's skeleton
  const want = p.clips === undefined || p.clips === true ? null : p.clips === false ? [] : [p.clips].flat();
  if (want) for (const n of want) if (!state.clips.some((c) => c.name === n)) { const h = closestName(n, state.clips.map((c) => c.name)); throw new Error(`copy_body.clips: no clip '${n}'${h ? `; did you mean '${h}'?` : ''}`); }
  const src = state.bones.filter((b) => set.has(b.name)), played = [], skipped = [], bonesOld = state.bones;
  const next = state.clips.map((clip) => {
    if (want && !want.includes(clip.name)) return clip;
    if (clip.destruction) { skipped.push(clip.name); return clip; }
    const { fn, duration: D } = clipSampler(clip, bonesOld), n = Math.max(2, Math.round(D * (clip.fps ?? S.fps ?? 30)) + 1), loop = clip.loop !== false, late = loop ? p.delay % D : Math.min(p.delay, D * 0.5);
    const times = [...new Set([...Array.from({ length: n }, (_, i) => (i / (n - 1)) * D), ...(clip.steps || []).filter((x) => x > 0 && x < D)])].sort((a, b) => a - b);
    // (a loop runs `late` behind; a one-time clip starts late, holds its first pose until then, and ends together)
    const when = (t) => (loop ? (((t - late) % D) + D) % D : late ? Math.max(0, ((t - late) * D) / (D - late)) : t);
    const pose = times.map((t) => worldPose(bonesOld, fn(loop && !late ? t : when(t)))), roots = times.map((t) => fn(t).root || [0, 0, 0]);
    const quats = {}, moves = {}, scales = {};
    for (const b of src) {
      const top = p.from.includes(b.name) && !(b.parent && set.has(b.parent)), par = b.parent ? by.get(b.parent) : null, restT = par ? sub(b.head, par.head) : b.head, Q = [], M = [], Sc = []; let rq = false, rm = false, rs = !!b.hideAtRest, last = null;
      const own0 = top && !(p.parent ?? b.parent) && !b.control;
      times.forEach((t, i) => {
        const w = pose[i].get(b.name), pw = par ? pose[i].get(par.name) : null;
        let q = pw ? quatMul(quatInv(pw.q), w.q) : w.q; const l = Math.hypot(...q); q = q.map((x) => x / l);
        let m = sub(w.lt || (pw ? quatRotate(quatInv(pw.q), sub(w.p, pw.p)) : w.p), restT); const s = w.ls || w.s || [1, 1, 1];
        if (turn) q = quatMul(quatMul(Y, q), Yi);
        if (last && last[0] * q[0] + last[1] * q[1] + last[2] * q[2] + last[3] * q[3] < 0) q = q.map((x) => -x); last = q;
        m = scale(vec(m), k); if (own0) m = sub(m, roots[i]); // (a clip's root moves every bone without a parent, the copy's too)
        if (Math.abs(q[3]) < 1 - 1e-9) rq = true; if (Math.hypot(...m) > 1e-7) rm = true; if (Math.abs(s[0] - 1) + Math.abs(s[1] - 1) + Math.abs(s[2] - 1) > 1e-7) rs = true;
        Q.push([t, q.map(r7)]); M.push([t, m.map(r7)]); Sc.push([t, [...s]]);
      });
      if (rq) quats[nm(b.name)] = Q; if (rm) moves[nm(b.name)] = M; if (rs) scales[nm(b.name)] = Sc;
    }
    played.push(clip.name);
    const mood = {}; for (const m of faces) { const n0 = m.name.slice(as.length + 1), W = times.map((t) => [t, r5(fn(when(t)).morphs?.[n0] ?? 0)]); if (W.some((w) => w[1])) mood[m.name] = W; }
    const own1 = (c) => ({ ...(Object.keys(mood).length ? { morphs: { ...(c.morphs || {}), ...mood } } : {}), ...(linked.length ? { disable: [...new Set([...(c.disable || []), ...linked])] } : {}), quats: { ...(c.quats || {}), ...quats }, moves: { ...(c.moves || {}), ...moves }, ...(c.scales || Object.keys(scales).length ? { scales: { ...(c.scales || {}), ...scales } } : {}) });
    if (!clip.procedural) return { ...clip, ...own1(clip) };
    const { name, fps, layer, springs } = clip; // (a procedural clip has no keys: the copy's motion is laid over it)
    return { name, duration: D, loop, keys: {}, root: null, ...own1({}), ...(fps != null ? { fps } : {}), ...(layer != null ? { layer } : {}), ...(springs != null ? { springs } : {}), layerOn: clip };
  });
  // (springs are simulated on the copy itself, from the same settings: what was sampled is the motion before them)
  state.bones = [...state.bones, ...bones]; state.shapes.push(...shapes); state.solids.push(...solids); state.clips = next; if (faces.length) state.morphs.push(...faces);
  if (skipped.length) notes.push(`destruction clips are not copied: ${skipped.join(', ')}`);
  if (!state.clips.length) notes.push('there are no clips yet: only what stands before copy_body in the op list is copied. Put it after the clips and the copy plays them all');
  return { copied: p.from, as, bones: bones.length, solids: solids.length, shapes: shapes.length, ...(groups.size ? { groups: [...groups] } : {}), clips: played.length, ...(notes.length ? { notes } : {}) };
}

export const makeCopyOps = (parseColor) => ({
  copy_body: {
    group: 'compose',
    summary: 'Another one of a finished body, rig and clips included: a flock or a family in one model, a second head on the same shoulders, a row of candles, three bees round a hive. Copies the bones under `from` with their joints (gears and pistons keep working in clips you add later), springs, solids, flesh, paint, sockets and overlap rules, and how they move in every clip so far (IK and procedural walks solved), delay seconds later if you like, so the group does not move in step. Everything is named <as>_<name>. Put it AFTER the body and its clips; clips added later key the copy by its own bone names.',
    params: {
      from: { type: 'strings', required: true, desc: "The bone (or bones) to copy, with everything under them: 'hips' = a whole body, 'neck' = a second neck and head. Not the control targets of its IK: the copy plays the solved motion." },
      as: { type: 'string', required: true, desc: "Goes in front of every name: 'b2' makes b2_hips, b2_jaw, b2_eye.L." },
      move: { type: 'vec3', desc: 'Where the copy stands: [dx,dy,dz] metres from the original.' },
      turn: { type: 'number', default: 0, desc: 'Turned this many degrees about the upright (180 = faces the other way; its walk then goes that way too).' },
      scale: { type: 'number', default: 1, desc: 'Size (0.6 = a chick beside its mother), about the point on the floor under the first bone (about its joint, when it hangs from a parent). Steps get shorter with it.' },
      parent: { type: 'string', desc: "The bone the copy hangs from (default: the original's own parent; a whole body has none)." },
      delay: { type: 'number', default: 0, desc: 'Seconds the copy moves behind the original in every clip: 0.1-0.3 makes a flock ripple. A loop still loops; a one-time clip starts late and ends together.' },
      clips: { type: 'any', default: true, desc: 'true = it plays in every clip; [names] = only these; false = it stands still.' },
      recolor: { type: 'object', desc: 'Colour swaps {from: to} on the copy, e.g. {"#22252b": "#5a4a3a"}.' },
      materials: { type: 'object', desc: 'Material swaps {from: to} on the copy, names of presets or add_material.' },
    },
    example: { op: 'copy_body', from: 'hips', as: 'b2', move: [0.5, 0, -0.2], turn: -20, scale: 0.8, delay: 0.15 },
    apply: (state, p) => copyBody(state, p, parseColor),
  },
});
