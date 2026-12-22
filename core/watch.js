// Watching a build (Dec 2026). build()'s progress hook (opts.onProgress) turned into small JSON events that the
// viewer draws while the build runs (web/watch.js): the bones in op order, a coarse ghost of every SDF shape, each
// flesh group's meshing progress and then its real surface, the solids one by one, the skin. Presentation only: it
// reads what the build hands it and never changes it, so the GLB is the same watched or not.
//
// A Forge keeps one BuildWatch per op hash. It keeps the raw events (references to data the build result holds
// anyway) and makes JSON only for listeners, so a build nobody watches pays for nothing but the build's yields; a
// viewer that joins halfway gets everything so far replayed, then the rest live.
import { replay } from './ops.js';
import { manifoldNow } from './build.js';

const b64 = (ta) => Buffer.from(ta.buffer, ta.byteOffset, ta.byteLength).toString('base64');
const r4 = (v) => +Number(v).toFixed(4);
const pt = (p) => p.map(r4);
const SOLID_TRIS = 200000; // past this many solid triangles (a whole street of buildings) the rest go as names only

// positions + indices (+ sRGB 0..1 colours) as base64: Float32 / Uint16 or Uint32 (w = bytes per index) / Uint8
export function meshJSON(positions, indices, colors = null) {
  const nv = positions.length / 3, small = nv < 65536;
  const out = { p: b64(Float32Array.from(positions)), i: b64(small ? Uint16Array.from(indices) : Uint32Array.from(indices)), w: small ? 2 : 4 };
  if (colors) { const c = new Uint8Array(colors.length); for (let k = 0; k < c.length; k++) c[k] = Math.max(0, Math.min(255, Math.round(colors[k] * 255))); out.c = b64(c); }
  return out;
}

// One line per op for the viewer's ticker: "add_shape neck2 (capsule) x2"
export function opLabel(o) {
  if (o.op === 'settings') return `settings ${Object.keys(o).filter((k) => k !== 'op').join(', ')}`.slice(0, 80);
  const name = o.id ?? o.name ?? o.bone ?? o.part ?? o.clip ?? o.doc ?? '';
  const kind = o.kind ?? o.prim?.kind ?? o.csg?.prim?.kind ?? o.template ?? '';
  return `${o.op}${name !== '' ? ' ' + name : ''}${kind && kind !== name ? ` (${kind})` : ''}${o.mirror ? ' x2' : ''}`.slice(0, 80);
}

// Which op made each bone (first op that named it), shape and solid (the op that left the object as it is): one more
// replay with a hook after every op. Shapes and solids by their place in the final state's lists.
export function opTags(ops) {
  const seen = new Map(), bones = new Map();
  const { state } = replay(ops, (i, st) => {
    for (const b of st.bones) if (!bones.has(b.name)) bones.set(b.name, i);
    for (const o of st.shapes) if (!seen.has(o)) seen.set(o, i);
    for (const o of st.solids) if (!seen.has(o)) seen.set(o, i);
  });
  return { bones, shapes: state.shapes.map((o) => seen.get(o) ?? -1), solids: state.solids.map((o) => seen.get(o) ?? -1) };
}

// A coarse mesh of one SDF shape on its own (16-48 voxels across): what the viewer shows as the shape is "added".
export function ghostMesh(s, W = manifoldNow()) {
  if (!W || s.mode === 'shell' || !s.f || !s.aabb) return null;
  const [lo, hi] = s.aabb, d = hi.map((h, i) => h - lo[i]), big = Math.max(...d);
  if (!(big > 0) || !Number.isFinite(big)) return null;
  for (const div of [1, 2]) { // (a thin plate can fall between coarse voxels: once more at twice the resolution)
    const e = Math.min(big / 16, Math.max(Math.min(...d) / 2.5, big / 48)) / div;
    const m = W.Manifold.levelSet((p) => -s.f(p), { min: lo.map((x) => x - e), max: hi.map((x) => x + e) }, e, 0, -1);
    try {
      const g = m.getMesh(), np = g.numProp, nv = g.vertProperties.length / np;
      if (!g.triVerts.length) continue;
      const pos = new Float32Array(nv * 3);
      for (let i = 0; i < nv; i++) for (let c = 0; c < 3; c++) pos[i * 3 + c] = g.vertProperties[i * np + c];
      return meshJSON(pos, g.triVerts);
    } finally { m.delete(); }
  }
  return null;
}

export class BuildWatch {
  constructor(doc, hash, ops) {
    this.doc = doc; this.hash = hash; this.ops = ops;
    this.t0 = Date.now(); this.raw = []; this.json = new WeakMap(); this.listeners = new Set();
    this._tags = null; this.solidTris = 0;
    this.hook = (ev) => this.push(ev); // build(state, { onProgress: watch.hook })
  }
  get tags() { return (this._tags ||= opTags(this.ops)); }
  push(ev) {
    const rec = { ev, ms: Date.now() - this.t0 };
    if (ev.stage !== 'meshing') this.raw.push(rec); // (meshing progress is live only: a late viewer gets the stage, then the next tick)
    if (this.listeners.size) { const j = this.toJSON(rec); for (const f of this.listeners) try { f(j); } catch {} }
  }
  // Forge-level events, already JSON: built, export, error
  note(e) { this.push({ stage: '_note', e }); }
  listen(fn) {
    for (const rec of this.raw) fn(this.toJSON(rec));
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  toJSON(rec) {
    let j = this.json.get(rec);
    if (!j) { j = { ...this.make(rec.ev), ms: rec.ms }; if (rec.ev.stage !== 'meshing') this.json.set(rec, j); }
    return j;
  }
  make(ev) {
    switch (ev.stage) {
      case '_note': return ev.e;
      case 'skeleton': {
        const t = this.tags;
        return { t: 'plan', doc: this.doc, hash: this.hash, ops: this.ops.map(opLabel),
          bones: ev.bones.map((b) => ({ n: b.name, p: b.parent || null, h: pt(b.head), e: pt(b.tail), op: t.bones.get(b.name) ?? -1, ...(b.fx ? { fx: true } : {}) })) };
      }
      case 'shapes': {
        const t = this.tags;
        return { t: 'shapes', edge: r4(ev.edge), solids: ev.solids, morphs: ev.morphs, marks: ev.marks,
          groups: [...ev.groups].map(([g, list]) => ({ g, shapes: list.map((s) => { const k = ev.shapeIdx.get(s);
            return { k, op: t.shapes[k] ?? -1, id: s.id || null, kind: s.kind, mode: s.mode, rgb: (s.rgb || [0.8, 0.75, 0.66]).map(r4), m: ghostMesh(s) }; }) })) };
      }
      case 'mesh': return { t: 'mesh', g: ev.group, i: ev.i, n: ev.n, vox: ev.voxels, shapes: ev.shapes, est: r4(ev.est), edge: r4(ev.edge), direct: ev.direct };
      case 'meshing': return { t: 'meshing', g: ev.group, f: r4(ev.f) };
      case 'simplify': return { t: 'simplify', g: ev.group, raw: ev.rawTris, budget: ev.budget };
      case 'surface': return { t: 'surface', g: ev.group, m: meshJSON(ev.positions, ev.indices, ev.colors) };
      case 'solid': {
        const tris = ev.indices.length / 3, send = this.solidTris + tris <= SOLID_TRIS;
        if (send) this.solidTris += tris;
        return { t: 'solid', i: ev.i, n: ev.n, name: ev.name, bone: ev.bone || null, op: this.tags.solids[ev.i] ?? -1, rgb: ev.rgb.map(r4), m: send ? meshJSON(ev.positions, ev.indices) : null };
      }
      case 'morphs': case 'marks': return { t: 'stage', s: ev.stage, n: ev.n };
      case 'weights': return { t: 'weights', i: ev.i, n: ev.n, part: ev.part, kind: ev.kind };
      case 'skinned': return { t: 'skinned', parts: ev.parts.filter((p) => p.joints).map((p) => {
        // each vertex's strongest bone (the viewer paints it in that bone's Weights-view colour)
        const n = p.positions.length / 3, dom = new Uint16Array(n);
        let same = true;
        for (let i = 0; i < n; i++) {
          let best = 0;
          for (let k = 1; k < 4; k++) if (p.weights[i * 4 + k] > p.weights[i * 4 + best]) best = k;
          dom[i] = p.joints[i * 4 + best];
          if (dom[i] !== dom[0]) same = false;
        }
        return same ? { name: p.name, bone: n ? dom[0] : 0 } : { name: p.name, dom: b64(dom) };
      }) };
      default: return { t: 'stage', s: ev.stage };
    }
  }
}
