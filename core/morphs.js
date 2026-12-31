// Blend shapes (glTF morph targets): facial expressions, blinks, visemes, a fatter belly, corrective shapes.
// A morph is a list of edits to the SDF shapes (move the jaw, grow the belly, add an eyelid that only exists in the
// morph). Its target is computed per vertex on the SAME mesh: the vertex first rides along with any shape that moved,
// turned or scaled (weighted by how much that shape owns the vertex), then settles onto the edited surface with a
// few Newton steps along the field gradient. Topology never changes, so the deltas are a standard glTF morph target
// (POSITION + NORMAL), applied before skinning in every engine. Clips key their weights (add_clip morphs).
import { prepShape, makeField, memberships } from './sdf.js';
import { add, sub, dot, cross, norm, len, quatFromEuler, quatInv, quatRotate, mirrorName, closestName } from './math.js';

// ---------------------------------------------------------------- edits on raw shape records
const r6 = (x) => Math.round(x * 1e6) / 1e6;
const shift = (pt, d) => (pt == null ? pt : Array.isArray(pt) ? pt.map((x, i) => r6(x + d[i]))
  : typeof pt === 'string' ? { at: pt, offset: [...d] } : { at: pt.at, offset: (pt.offset || [0, 0, 0]).map((x, i) => r6(x + d[i])) });
const mirP = (pt) => (pt == null ? pt : Array.isArray(pt) ? [-pt[0], pt[1], pt[2]] : typeof pt === 'string' ? mirrorName(pt) : { at: mirrorName(pt.at), offset: pt.offset ? [-pt.offset[0], pt.offset[1], pt.offset[2]] : undefined });
const pat = (g) => new RegExp('^' + g.split('').map((ch) => (ch === '*' ? '.*' : ch === '?' ? '.' : ch.replace(/[.+^${}()|[\]\\/]/g, '\\$&'))).join('') + '$');
const SETTABLE = ['center', 'from', 'to', 'radius', 'tipRadius', 'radii', 'size', 'thickness', 'rounding', 'rotation', 'blend', 'color'];
const NEED = { sphere: ['center', 'radius'], ellipsoid: ['center', 'radii'], capsule: ['from', 'to', 'radius'], cone: ['from', 'to', 'radius'], box: ['center', 'size'], cylinder: ['from', 'to', 'radius'], torus: ['center', 'radius', 'thickness'] };

// stretch (add_morph stretch:true): a sphere scaled unevenly becomes an ellipsoid (without it only the first number counts)
export function applyMorphEdits(shapes, edits, { stretch = false } = {}) {
  const out = shapes.map((s) => ({ ...s }));
  for (const e of edits) {
    if (e.add) { out.push({ mode: 'add', group: 'body', ...e.add }); continue; }
    const res = [].concat(e.ids ?? e.id).map(pat);
    for (const s of out) {
      if (!res.some((r) => r.test(s.id))) continue;
      if (e.translate) for (const k of ['center', 'from', 'to']) if (s[k] != null) s[k] = shift(s[k], e.translate);
      if (e.rotate) s.rotation = (s.rotation || [0, 0, 0]).map((x, i) => r6(x + e.rotate[i]));
      if (e.scale != null) {
        const k = [].concat(e.scale), sc = (i) => k[Math.min(i, k.length - 1)];
        if (stretch && s.kind === 'sphere' && typeof s.radius === 'number' && k.length === 3 && !(k[0] === k[1] && k[1] === k[2])) { s.kind = 'ellipsoid'; s.radii = k.map((x) => r6(s.radius * x)); delete s.radius; }
        if (Array.isArray(s.radii)) s.radii = s.radii.map((x, i) => r6(x * sc(i)));
        if (Array.isArray(s.size)) s.size = s.size.map((x, i) => r6(x * sc(i)));
        if (s.radius != null) s.radius = Array.isArray(s.radius) ? s.radius.map((x) => r6(x * sc(0))) : r6(s.radius * sc(0));
        if (s.tipRadius != null) s.tipRadius = r6(s.tipRadius * sc(0));
        if (s.thickness != null) s.thickness = r6(s.thickness * sc(0));
      }
      if (e.set) Object.assign(s, e.set);
    }
  }
  return out;
}
function mirrorEdits(edits) {
  return edits.map((e) => {
    if (e.add) {
      const a = { ...e.add, id: mirrorName(e.add.id) };
      for (const k of ['center', 'from', 'to']) if (a[k] != null) a[k] = mirP(a[k]);
      if (a.bone) a.bone = mirrorName(a.bone);
      if (a.rotation) a.rotation = [a.rotation[0], -a.rotation[1], -a.rotation[2]];
      return { add: a };
    }
    const m = { ...e, ids: [].concat(e.ids ?? e.id).map(mirrorName) };
    delete m.id;
    if (e.translate) m.translate = [-e.translate[0], e.translate[1], e.translate[2]];
    if (e.rotate) m.rotate = [e.rotate[0], -e.rotate[1], -e.rotate[2]];
    if (e.set) { m.set = { ...e.set }; for (const k of ['center', 'from', 'to']) if (m.set[k] != null) m.set[k] = mirP(m.set[k]); }
    return m;
  });
}

export const MORPH_OPS = {
  add_morph: {
    group: 'morphs',
    summary: 'Blend shape (glTF morph target): edits to shapes that define one expression or body change, e.g. jawOpen = move the jaw shape down and enlarge the mouth carve; blink.L = add an eyelid that only exists in the morph; fat = scale the belly. The mesh keeps its topology; each vertex is carried to the edited surface. Key its weight 0..1 in add_clip morphs.',
    params: {
      name: { type: 'string', required: true, desc: 'Morph name, e.g. "jawOpen", "blink.L", "smile", "fat".' },
      edits: { type: 'array', required: true, desc: 'List of {ids: "jaw" | ["brow*"], translate?: [dx,dy,dz], rotate?: [rx,ry,rz] deg (added), scale?: k | [kx,ky,kz] (radii / size per axis; a single radius - capsule, cone, cylinder, torus - takes only the first number), set?: {shape fields: no color, a blend shape moves vertices only}} and/or {add: {id, kind, ... like add_shape}} (a shape present only in this morph).' },
      stretch: { type: 'bool', desc: 'A sphere given an uneven scale [kx,ky,kz] becomes an ellipsoid in the morph (flatten a ball to a disc). Without it a sphere takes only kx. The tools write it on new ops with an uneven scale.' },
      mirror: { type: 'bool', default: false, desc: 'Also make the mirrored morph (name.L -> name.R, ids and x mirrored).' },
    },
    example: { op: 'add_morph', name: 'jawOpen', edits: [{ ids: 'jaw', translate: [0, -0.03, -0.005] }, { ids: 'mouth', scale: [1, 3, 1], translate: [0, -0.012, 0] }] },
    apply(state, p) {
      state.morphs ||= [];
      const ids = new Set(state.shapes.map((s) => s.id));
      const check = (edits, nm) => {
        if (!Array.isArray(edits) || !edits.length) throw new Error(`add_morph '${nm}': edits must be a non-empty list`);
        edits.forEach((e, i) => {
          const at = `add_morph '${nm}' edit ${i}`;
          if (e.add) {
            const a = e.add;
            if (!a.id || !a.kind || !NEED[a.kind]) throw new Error(`${at}: add needs id and kind (${Object.keys(NEED).join(', ')})`);
            for (const k of NEED[a.kind]) if (a[k] == null) throw new Error(`${at}: a ${a.kind} needs '${k}'`);
            if (ids.has(a.id)) throw new Error(`${at}: shape '${a.id}' already exists (an added shape needs a new id)`);
            return;
          }
          const list = [].concat(e.ids ?? e.id ?? []);
          if (!list.length) throw new Error(`${at}: needs ids (shape ids or patterns) or add`);
          for (const g of list) if (![...ids].some((id) => pat(g).test(id))) {
            // a solid (teeth, eyes, armour) is rigid: a morph only reshapes the flesh field, so say how to move one instead
            const solids = state.solids.filter((s) => pat(g).test(s.name)).map((s) => s.name);
            if (solids.length) throw new Error(`${at}: '${g}' is ${solids.length > 1 ? `solids (${solids.slice(0, 6).join(', ')})` : 'a solid'}, and solids are rigid: a morph reshapes flesh shapes only. Move a solid with a bone (give it bone:'jaw' and key that bone in add_clip keys/moves) or show and hide it with add_clip scales:{bone: [[t, 0], [t, 1]]}; or make it a flesh shape (add_shape) so the morph can move it`);
            if ((state.marks || []).some((m) => pat(g).test(m.id))) throw new Error(`${at}: '${g}' is a mark, not a flesh shape: a morph edits flesh shapes (add_shape ids) only`);
            const h = closestName(g, [...ids]); throw new Error(`${at}: no shape matches '${g}'${h ? `; did you mean '${h}'?` : ''}`);
          }
          if (!e.translate && !e.rotate && e.scale == null && !e.set) throw new Error(`${at}: give translate, rotate, scale and/or set`);
          for (const k of Object.keys(e.set || {})) if (!SETTABLE.includes(k)) throw new Error(`${at}: set.${k} can't be morphed (settable: ${SETTABLE.join(', ')})`);
          for (const [k, n] of [['translate', 3], ['rotate', 3]]) if (e[k] && !(Array.isArray(e[k]) && e[k].length === n && e[k].every(Number.isFinite))) throw new Error(`${at}: ${k} must be [x,y,z]`);
        });
      };
      check(p.edits, p.name);
      // edits that change nothing on the mesh, said up front (a saved doc with them still replays)
      const warn = [];
      p.edits.forEach((e, i) => {
        if (e.set && 'color' in e.set) warn.push(`edit ${i}: set.color does nothing: a blend shape (glTF morph target) moves vertices and normals only, never colour. To change colour in a clip, put the coloured solids on a bone and switch them with add_clip visible:{<solid>:[[0,false],[0.5,true]]} (a morph and the switched part can be keyed together)`);
        const k = Array.isArray(e.scale) && e.scale.length === 3 && !(e.scale[0] === e.scale[1] && e.scale[1] === e.scale[2]) ? e.scale : null;
        if (!k || e.add) return;
        const hit = state.shapes.filter((s) => [].concat(e.ids ?? e.id ?? []).some((g) => pat(g).test(s.id)) && !Array.isArray(s.radii) && !Array.isArray(s.size) && s.radius != null && !(p.stretch && s.kind === 'sphere'));
        if (hit.length) warn.push(`edit ${i}: scale ${JSON.stringify(k)} on ${hit.slice(0, 4).map((s) => `'${s.id}' (${s.kind})`).join(', ')} uses only its first number ${k[0]}: ${hit[0].kind === 'sphere' ? 'a sphere has one radius; give the op stretch:true to make it an ellipsoid in the morph' : 'one radius takes one number; move from / to (translate, set) to change its length'}`);
      });
      const put = (name, edits) => { state.morphs = state.morphs.filter((m) => m.name !== name); state.morphs.push({ name, edits, ...(p.stretch ? { stretch: true } : {}) }); };
      put(p.name, p.edits);
      if (p.mirror) {
        const mn = mirrorName(p.name);
        if (mn === p.name) throw new Error(`add_morph mirror: name '${p.name}' needs a .L/.R side to mirror`);
        put(mn, mirrorEdits(p.edits));
        return { morphs: [p.name, mn], ...(warn.length ? { warn } : {}) };
      }
      return { morph: p.name, ...(warn.length ? { warn } : {}) };
    },
  },
  remove_morph: {
    group: 'morphs', summary: 'Delete a morph (and its keys in clips).',
    params: { name: { type: 'string', required: true, desc: 'Morph name.' } },
    apply(state, p) {
      if (!(state.morphs || []).some((m) => m.name === p.name)) throw new Error(`no morph '${p.name}'. Morphs: ${(state.morphs || []).map((m) => m.name).join(', ') || '(none)'}`);
      state.morphs = state.morphs.filter((m) => m.name !== p.name);
      for (const c of state.clips) if (c.morphs) delete c.morphs[p.name];
    },
  },
};

// ---------------------------------------------------------------- deltas
const segKinds = new Set(['capsule', 'cone', 'cylinder']);
const radAt = (s, u) => (s.kind === 'capsule' ? (Array.isArray(s.radius) ? s.radius[0] + (s.radius[1] - s.radius[0]) * u : s.radius) : s.kind === 'cone' ? s.radius + ((s.tipRadius ?? s.radius * 0.15) - s.radius) * u : s.radius);
function fromTo(a, b) {
  const d = dot(a, b);
  if (d < -0.999999) { const ax = norm(Math.abs(a[0]) < 0.9 ? cross(a, [1, 0, 0]) : cross(a, [0, 1, 0])); return [ax[0], ax[1], ax[2], 0]; }
  const c = cross(a, b), q = [c[0], c[1], c[2], 1 + d], l = Math.hypot(...q);
  return q.map((x) => x / l);
}
// Where a point riding on shape s goes when s becomes s2 (moved / turned / scaled).
function carry(s, s2, p) {
  if (segKinds.has(s.kind) && segKinds.has(s2.kind)) {
    const ab = sub(s.to, s.from), L2 = dot(ab, ab) || 1e-12, u = Math.max(0, Math.min(1, dot(sub(p, s.from), ab) / L2));
    const axisPt = add(s.from, ab.map((x) => x * u)), radial = sub(p, axisPt);
    const ab2 = sub(s2.to, s2.from), q = fromTo(norm(ab), norm(ab2)), k = radAt(s2, u) / (radAt(s, u) || 1e-9);
    return add(add(s2.from, ab2.map((x) => x * u)), quatRotate(q, radial).map((x) => x * k));
  }
  if (s.center && s2.center) {
    const q1 = quatFromEuler(s.rotation || [0, 0, 0]), q2 = quatFromEuler(s2.rotation || [0, 0, 0]);
    const local = quatRotate(quatInv(q1), sub(p, s.center));
    const ratio = s.kind === 'sphere' && s2.kind === 'ellipsoid' ? s2.radii.map((r) => r / (s.radius || 1e-9)) : s.kind === 'ellipsoid' ? s2.radii.map((r, i) => r / (s.radii[i] || 1e-9)) : s.kind === 'box' ? s2.size.map((r, i) => r / (s.size[i] || 1e-9)) : [1, 1, 1].map(() => (s2.radius ?? 1) / (s.radius ?? 1));
    return add(s2.center, quatRotate(q2, local.map((x, i) => x * ratio[i])));
  }
  return p;
}
const geoKey = (s) => JSON.stringify([s.kind, s.center, s.from, s.to, s.radius, s.tipRadius, s.radii, s.size, s.thickness, s.rounding, s.rotation, s.blend, s.mode, ...(s.smoothed ? [s.via, s.sections] : [])]);

// parts: built flesh parts carrying _shapes (resolved base shapes of that group) and _edge. resolve: raw -> resolved.
// Triangles a morph folds over or pulls to three times their length: the topology cannot change, so a big change of shape
// shows as slots and holes. -> {torn, of} over the triangles that move
function tears(part, dp, dn, edge) {
  const P = part.positions, N = part.normals, I = part.indices;
  let torn = 0, of = 0;
  for (let t = 0; t < I.length; t += 3) {
    const v = [I[t], I[t + 1], I[t + 2]];
    if (!v.some((i) => Math.hypot(dp[i * 3], dp[i * 3 + 1], dp[i * 3 + 2]) > 1e-4)) continue;
    of++;
    const o = v.map((i) => [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]]), q = v.map((i, j) => o[j].map((x, k) => x + dp[i * 3 + k]));
    const long = (a) => Math.max(len(sub(a[0], a[1])), len(sub(a[1], a[2])), len(sub(a[2], a[0])));
    const n = cross(sub(q[1], q[0]), sub(q[2], q[0])), vn = [0, 1, 2].map((k) => v.reduce((s, i) => s + N[i * 3 + k] + dn[i * 3 + k], 0));
    const facing = dot(n, vn) / (len(n) * len(vn) || 1), now = long(q), was = long(o);
    if ((facing < -0.25 && now > 3 * edge && now > 1.5 * was) || (now > 3 * was && now > 6 * edge)) torn++;
  }
  return { torn, of };
}

// RF-037 the most an edit moves the group's exposed surface: points on each changed shape's surface that are also on the
// group's surface, carried to the edited shape. Deterministic (seeded samples).
function intendedMove(B, changed, FB, e) {
  let seed = 98711, best = 0;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648), h = e * 0.1;
  for (const s of B) {
    const s2 = changed.get(s.id);
    if (!s2 || typeof s.f !== 'function' || !s.aabb || s.mode === 'paint') continue;
    const [lo, hi] = s.aabb;
    for (let k = 0; k < 160; k++) {
      let p = lo.map((x, j) => x + (hi[j] - x) * rnd());
      for (let it = 0; it < 8; it++) {
        const f = s.f(p), gr = [0, 1, 2].map((j) => { const a = [...p], b = [...p]; a[j] += h; b[j] -= h; return (s.f(a) - s.f(b)) / (2 * h); }), gl = len(gr) || 1;
        p = p.map((x, j) => x - (gr[j] / gl) * f);
      }
      if (Math.abs(s.f(p)) > e * 0.05 || Math.abs(FB(p)) > e * 0.5) continue; // off the shape, or buried in the group
      best = Math.max(best, len(sub(carry(s, s2, p), p)));
    }
  }
  return best;
}

export function computeMorphs(state, parts, resolve, warnings, post = (list) => list, ripped = [], weak = []) { // post: as the build did (merged chains)
  if (!state.morphs?.length) return;
  for (const m of state.morphs) {
    if (m.face) continue; // (add_expressions: core/faces.js, once the parts are merged)
    const raw = applyMorphEdits(state.shapes, m.edits, { stretch: !!m.stretch });
    let touched = 0;
    for (const part of parts) {
      if (part.kind !== 'flesh' || !part._shapes) continue;
      const g = part.name;
      const B = part._shapes, Mraw = raw.filter((s) => (s.group || 'body') === g);
      const baseRaw = state.shapes.filter((s) => (s.group || 'body') === g);
      if (JSON.stringify(baseRaw) === JSON.stringify(Mraw)) continue;
      const M = post(Mraw.map(resolve)), byId = new Map(M.map((s) => [s.id, s]));
      const changed = new Map(B.filter((s) => byId.has(s.id) && geoKey(s) !== geoKey(byId.get(s.id))).map((s) => [s.id, byId.get(s.id)]));
      const added = M.filter((s) => !B.some((b) => b.id === s.id));
      // region the morph can reach: changed shapes (before and after) and added shapes, padded by their blends
      const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
      let pad = part._edge * 3;
      for (const s of [...B.filter((b) => changed.has(b.id)), ...changed.values(), ...added]) { for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], s.aabb[0][i]); hi[i] = Math.max(hi[i], s.aabb[1][i]); } pad = Math.max(pad, (s.k || 0) * 3 + part._edge * 3); }
      if (!Number.isFinite(lo[0])) continue;
      const FB = makeField(B), FM = makeField(M), e = part._edge, h = e * 0.3;
      const grad = (F, x) => [0, 1, 2].map((i) => { const a = [...x], b = [...x]; a[i] += h; b[i] -= h; return (F(a) - F(b)) / (2 * h); });
      const P = part.positions, N = part.normals, n = P.length / 3;
      const dp = new Float32Array(n * 3), dn = new Float32Array(n * 3);
      let maxDisp = 0, moved = 0, unreached = 0;
      for (let i = 0; i < n; i++) {
        const p = [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]];
        if (p.some((x, k) => x < lo[k] - pad || x > hi[k] + pad)) continue;
        // ride along with moved shapes, weighted by how much each owns this vertex
        const ms = memberships(B, p, e);
        let ws = 0, pred = [0, 0, 0];
        for (const x of ms) { if (x.paint) continue; ws += x.w; const s2 = changed.get(x.s.id); if (s2) pred = add(pred, sub(carry(x.s, s2, p), p).map((v) => v * x.w)); }
        if (ws > 0) pred = pred.map((v) => v / ws);
        if (len(pred) < 1e-7 && Math.abs(FM(p) - FB(p)) < 1e-7) continue; // nothing here changes: no delta (not even residual noise)
        let q = add(p, pred);
        // settle onto the edited surface
        for (let it = 0; it < 16; it++) {
          const f = FM(q);
          if (Math.abs(f) < e * 0.01) break;
          const gr = grad(FM, q), g2 = dot(gr, gr);
          if (g2 < 1e-9) break;
          let st = gr.map((v) => (v * f) / g2);
          const sl = len(st); if (sl > e * 2) st = st.map((v) => (v * e * 2) / sl);
          q = sub(q, st);
        }
        if (Math.abs(FM(q)) > e * 0.5) unreached++;
        const d = sub(q, p), dl = len(d);
        if (dl < 1e-6) continue;
        moved++; maxDisp = Math.max(maxDisp, dl);
        dp.set(d, i * 3);
        const gn = grad(FM, q), gl = len(gn), nn = gl > 1e-9 ? gn.map((v) => v / gl) : [N[i * 3], N[i * 3 + 1], N[i * 3 + 2]];
        dn.set([nn[0] - N[i * 3], nn[1] - N[i * 3 + 1], nn[2] - N[i * 3 + 2]], i * 3);
      }
      // RF-037 how far the edit moves the exposed surface (what a full-detail mesh would show) against what the shipped
      // vertices deliver: a group simplified hard keeps too few vertices where the change happens (a blink that no longer closes)
      const want = intendedMove(B, changed, FB, e);
      if (want > e * 0.75 && maxDisp < want * 0.5) weak.push({ morph: m.name, group: g, got: maxDisp, want, tris: part.indices.length / 3, edge: e });
      if (!moved) continue;
      (part.morphs ||= []).push({ name: m.name, dp, dn, maxDisp, moved, unreached });
      const rip = tears(part, dp, dn, e);
      if (rip.torn > Math.max(12, rip.of * 0.05)) ripped.push({ morph: m.name, group: g, ...rip, maxDisp });
      touched++;
      if (unreached > Math.max(3, moved * 0.03)) warnings.push(`morph '${m.name}' on '${g}': ${unreached} of ${moved} moved vertices couldn't reach the edited surface (the change is too big or too far for a blend shape: move it with a bone, or split it into smaller edits)`);
    }
    if (!touched) warnings.push(`morph '${m.name}' changes nothing on any mesh (its edits leave every surface where it was)`);
  }
}
