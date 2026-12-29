// Document sessions: load/save .rig.json files, apply ops atomically (replay-validate), cache builds.
import fs from 'node:fs';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { createHash } from 'node:crypto';
import { replay } from './ops.js';
import { build, resolveBones } from './build.js';
import { check } from './check.js';
import { exportGLB } from './export.js';
import { rv } from './math.js';
import { axisOf } from './rig.js';
import { clipSampler } from './anim.js';
import { resolveSockets } from './sockets.js';
import { makeLods } from './lod.js';
import { includesChanged } from './include.js';
import { evaluate as evalContract } from './contract.js';
import { BuildWatch } from './watch.js';

import { ROOT, MODELS, HOME, ensureModels } from './paths.js';
import { paces } from './pace.js';
export { ROOT, MODELS, HOME };
export const events = new EventEmitter();
const safe = (n) => { if (!/^[\w.-]{1,64}$/.test(n)) throw new Error(`bad doc name '${n}' (letters, digits, _ . - only)`); return n; };
const file = (n) => path.join(MODELS, `${safe(n)}.rig.json`);

export function listDocs() {
  ensureModels();
  return fs.readdirSync(MODELS).filter((f) => f.endsWith('.rig.json')).map((f) => {
    const st = fs.statSync(path.join(MODELS, f));
    return { name: f.replace(/\.rig\.json$/, ''), modified: st.mtime.toISOString() };
  }).sort((a, b) => b.modified.localeCompare(a.modified));
}

// what list_docs replies with: a machine holds hundreds of docs, so the newest few, the total and a name filter
export function docListing(docs, { match = null, limit = 40 } = {}) {
  const re = match ? new RegExp(String(match).replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*'), 'i') : null;
  const hit = re ? docs.filter((d) => re.test(d.name)) : docs, n = Math.max(1, Math.round(limit) || 40);
  return { total: hit.length, docs: hit.slice(0, n), ...(hit.length > n ? { note: `the newest ${n} of ${hit.length}: narrow with match (part of a name, * allowed) or raise limit` } : {}) };
}
// set_ops {at}: replace `remove` ops from index `at` with `ops`, so changing one step does not mean sending them all
export function spliceOps(list, ops, at, remove = 1) {
  if (!Number.isInteger(at) || at < 0 || at > list.length) throw new Error(`set_ops.at: an op index 0..${list.length} (get_doc {what:'ops'} shows them), got ${at}`);
  return [...list.slice(0, at), ...ops, ...list.slice(at + Math.max(0, Math.round(remove)))];
}

// cache key part for a GLB variant (export_glb / viewer overrides); '' = the doc's own settings
const variantKey = (o = {}) => (o.textureSize ? `|ts${o.textureSize}` : '') + ((o.scale != null && o.scale !== 1) || o.textureFormat || o.textureQuality != null ? `|fin${JSON.stringify([o.scale ?? 1, o.textureFormat || null, o.textureQuality ?? null])}` : '') + (o.rig || o.skipClips?.length || o.vertices || o.textures || o.single != null || o.tint ? '|' + JSON.stringify([o.rig || null, o.skipClips || null, o.vertices || null, ...(o.textures ? [o.textures] : []), ...(o.single != null || o.tint ? [o.single ?? null, o.tint || null] : [])]) : '');

const cache = new Map(); // name -> {mtime, forge}
export function openDoc(name, { create = false } = {}) {
  const f = file(name);
  if (!fs.existsSync(f)) {
    if (!create) {
      const words = name.toLowerCase().split(/[_.-]+/).filter((w) => w.length > 2), like = listDocs().map((d) => d.name).filter((n) => words.some((w) => n.toLowerCase().includes(w))).slice(0, 6);
      throw new Error(`no doc '${name}'${like.length ? `; like it: ${like.join(', ')}` : ''}. apply_ops or new_model makes it (or pass create:true); list_docs {match} finds others.`);
    }
    fs.mkdirSync(MODELS, { recursive: true });
    fs.writeFileSync(f, JSON.stringify({ format: 'rig-forge/1', name, ops: [] }, null, 1));
  }
  const mtime = fs.statSync(f).mtimeMs;
  const c = cache.get(name);
  if (c && c.mtime === mtime) return c.forge;
  const forge = new Forge(name, JSON.parse(fs.readFileSync(f, 'utf8')));
  cache.set(name, { mtime, forge });
  return forge;
}

export class Forge {
  constructor(name, doc) {
    this.name = name;
    this.doc = { format: 'rig-forge/1', name, ops: [], ...doc };
    this.state = replay(this.doc.ops).state;
    this._build = null;
  }
  save() {
    const f = file(this.name);
    ensureModels(); // (a fresh clone has no models/ folder until the first save)
    fs.writeFileSync(f, JSON.stringify(this.doc, null, 1));
    cache.set(this.name, { mtime: fs.statSync(f).mtimeMs, forge: this });
    events.emit('change', { doc: this.name, ops: this.doc.ops.length, hash: this.hash() });
  }
  // (a doc that includes others changes when they do: replay again, and let their file times into the hash)
  hash() {
    if (this.state.includes?.length && includesChanged(this.state)) { this.state = replay(this.doc.ops).state; this._build = null; }
    return createHash('sha1').update(JSON.stringify(this.doc.ops) + (this.state.includes || []).map((i) => `${i.doc}@${i.mtime}`).join('|')).digest('hex').slice(0, 12);
  }
  // Append ops; all-or-nothing. Returns per-op results.
  apply(ops) {
    if (!Array.isArray(ops)) ops = [ops];
    const next = [...this.doc.ops, ...ops.map((o) => ({ ...o }))];
    const { state, results } = replay(next);
    this.doc.ops = next; this.state = state; this._build = null;
    this.save();
    return results.slice(-ops.length);
  }
  setOps(ops) {
    const { state } = replay(ops);
    this.doc.ops = ops; this.state = state; this._build = null;
    this.save();
  }
  // All-or-nothing for real: keep the new op list only if it replays AND builds AND checks. Before this, a batch
  // that passed validation but crashed in build/check was saved anyway, and every later apply_ops hit the same crash.
  async applyChecked(ops, checkOpts = { flex: true }) {
    if (!Array.isArray(ops)) ops = [ops];
    const { results, rep } = await this.commitChecked([...this.doc.ops, ...ops.map((o) => ({ ...o }))], checkOpts);
    return { results: results.slice(-ops.length), rep };
  }
  async commitChecked(next, checkOpts = { flex: true }) {
    const prev = { ops: this.doc.ops, state: this.state, build: this._build };
    const { state, results } = replay(next);
    this.doc.ops = next; this.state = state; this._build = null;
    let rep;
    try { rep = await this.check(checkOpts); }
    catch (e) {
      this.doc.ops = prev.ops; this.state = prev.state; this._build = prev.build;
      const at = (e.stack || '').split('\n').find((l) => /core[\\/]\w+\.js/.test(l))?.match(/core[\\/](\w+\.js:\d+)/)?.[1];
      throw new Error(`${e.message}${at ? ` (at ${at})` : ''}. These ops make the build or check fail, so they were NOT applied; the doc is unchanged.`);
    }
    this.save();
    return { results, rep };
  }
  undo(n = 1) {
    const removed = this.doc.ops.slice(-n);
    this.setOps(this.doc.ops.slice(0, Math.max(0, this.doc.ops.length - n)));
    return removed;
  }
  // One build per op hash: a second caller while it runs (the viewer's GLB request during an MCP check) waits for
  // the same build. Its progress goes to this op list's BuildWatch (core/watch.js) for viewers that watch it.
  async build() {
    const h = this.hash();
    if (this._build && this._build.hash === h) return this._build.result;
    if (this._building?.hash === h) return this._building.promise;
    const w = this.watcher(), t0 = Date.now();
    const promise = build(this.state, { onProgress: w.hook }).then((result) => {
      this._build = { hash: h, result };
      w.note({ t: 'built', ms: Date.now() - t0, tris: result.stats.tris });
      return result;
    }, (e) => { w.note({ t: 'error', msg: e.message }); throw e; })
      .finally(() => { if (this._building?.promise === promise) this._building = null; });
    this._building = { hash: h, promise };
    return promise;
  }
  // The BuildWatch of the current op list (made on first ask; the next op list gets a new one).
  watcher() {
    const h = this.hash();
    if (this._watch?.hash !== h) this._watch = new BuildWatch(this.name, h, this.doc.ops);
    return this._watch;
  }
  built() { return this._build?.hash === this.hash(); }
  // Drop this op list's build and GLBs, so the next ask builds again (the viewer's "Watch build": the same build, drawn)
  forget() { if (!this._building) { this._build = null; this._glbs = null; this._lodGlb = null; this._watch = null; } }
  // Is this GLB version ready without building (the viewer's watch stream says 'cached' and closes)?
  glbReady(opts = {}, lod = 0) {
    const h = this.hash();
    return lod ? this._lodGlb?.hash === h && this._lodGlb.files.has(lod + variantKey(opts)) : !!this._glbs?.has(h + variantKey(opts));
  }
  async check(opts) {
    const b = await this.build(); if (this.state.lods) await makeLods(this.state, b);
    const rep = check(this.state, b, { ...(opts || {}), moves: this.doc.moves || null });
    if (rep.meta) { rep.meta = { doc: this.name, hash: this.hash(), ...rep.meta }; this._meta = { hash: this.hash(), meta: rep.meta }; }
    return rep;
  }
  // The measured metadata (core/contract.js): sizes, per-clip extents, moves, points, and the contract's result. The
  // one a full check made for this op list when there is one (it carries the audit's seams), else measured now.
  async meta() {
    const h = this.hash();
    if (this._meta?.hash === h) return this._meta.meta;
    const ev = evalContract(this.state, await this.build(), { moves: this.doc.moves || null });
    this._meta = { hash: h, meta: { doc: this.name, hash: h, ...ev.meta } };
    return this._meta.meta;
  }
  // Cached per op hash (baking textures takes seconds; the viewer and export_glb ask for the same GLB repeatedly).
  // report (optional object) receives what the export wrote: mode, materials, atlas/bake stats.
  // opts.textures: 'vertex' = the vertex-colour preview of a baked doc (no texture bake: what look renders use)
  // opts: { rig, skipClips, vertices, single, tint } override settings.rig / .skipClips / .vertices / .single / .tint for this file
  // (core/rigmode.js, core/slim.js). Each variant is cached on its own (the viewer flips between them).
  async glb(report = null, opts = {}) {
    // a re-imported paint texture keeps its name (same op hash): its file time is part of the key
    const pt = this.state.settings.paintTexture, ptf = pt ? path.join(MODELS, 'textures', `${pt}.png`) : null;
    const h = this.hash() + variantKey(opts) + (ptf && fs.existsSync(ptf) ? `|paint${fs.statSync(ptf).mtimeMs}` : '');
    this._glbs ||= new Map();
    let g = this._glbs.get(h);
    if (!g) {
      const info = {};
      // a doc with a contract carries its measured numbers in the GLB (scene extras.rigforge)
      const meta = this.state.contract ? await this.meta() : null;
      const built = await this.build();
      this.watcher().note({ t: 'export', clips: this.state.clips.length, bake: (this.state.settings.textures || 'vertex') === 'bake' && opts.textures !== 'vertex' });
      g = { bytes: await exportGLB(this.state, built, { name: this.name, report: info, textureDir: path.join(MODELS, 'textures'), rig: opts.rig || null, skipClips: opts.skipClips || null, vertices: opts.vertices || null, textures: opts.textures || null, textureSize: opts.textureSize || null, single: opts.single ?? null, tint: opts.tint || null, scale: opts.scale ?? null, textureFormat: opts.textureFormat || null, textureQuality: opts.textureQuality ?? null, meta }), info };
      for (const k of this._glbs.keys()) if (!k.startsWith(this.hash())) this._glbs.delete(k); // an older op list's files
      if (this._glbs.size >= 8) this._glbs.delete(this._glbs.keys().next().value);
      this._glbs.set(h, g);
    }
    if (report) Object.assign(report, g.info);
    return g.bytes;
  }
  // The ground speed of each walk, run and trot (core/pace.js), at an export scale: export_glb reports it
  async pace(scale = 1) { return paces(this.state, await this.build(), scale); }
  // One LOD level (add_lods) as a complete GLB of its own: same skeleton, clips, morphs, sockets and colliders as LOD0
  // (both taken from the full mesh, so every file agrees), textures at half size per level. Cached per op hash.
  async lodGlb(n, report = null, opts = {}) {
    const L = (await makeLods(this.state, await this.build())).find((x) => x.level === n);
    if (!this.state.lods) throw new Error(`'${this.name}' has no LODs (add_lods first)`);
    if (!L) throw new Error(`'${this.name}' has LOD levels 1..${this.state.lods.levels.length}, not ${n}`);
    const h = this.hash();
    if (this._lodGlb?.hash !== h) this._lodGlb = { hash: h, files: new Map() };
    const key = n + variantKey(opts);
    if (!this._lodGlb.files.has(key)) {
      const built = await this.build(), info0 = {};
      await this.glb(info0); // LOD0 first: its collider fit is reused
      const info = {};
      const bytes = await exportGLB(this.state, { ...built, parts: L.parts }, { name: `${this.name}_LOD${n}`, report: info, lods: false, fit: info0.physics || null, socketParts: built.parts, textureSize: Math.max(256, (this.state.settings.textureSize || 1024) >> n), textureDir: path.join(MODELS, 'textures'), rig: opts.rig || null, skipClips: opts.skipClips || null, vertices: opts.vertices || null, single: opts.single ?? null, tint: opts.tint || null, scale: opts.scale ?? null, textureFormat: opts.textureFormat || null, textureQuality: opts.textureQuality ?? null });
      this._lodGlb.files.set(key, { bytes, info: { ...info, level: n, tris: L.tris, ...(L.hull ? { hull: L.hull, verts: L.verts } : {}), deviation: L.dev, ...(L.proxy ? { proxy: L.shape === 'cards' ? 'cards' : L.alpha ? 'alpha' : true } : {}) } });
    }
    const f = this._lodGlb.files.get(key);
    if (report) Object.assign(report, f.info);
    return f.bytes;
  }
  // The viewer's LOD picker on a doc with no add_lods: this op list plus a default add_lods, never saved. It shares
  // this doc's build, full GLB and build watch, so picking a level only simplifies and exports that level.
  lodPreview() {
    if (this.state.lods) return this;
    const h = this.hash();
    if (this._preview?.hash !== h) {
      const p = new Forge(this.name, { ...this.doc, ops: [...this.doc.ops, { op: 'add_lods', people: true, ...(this.state.settings.style === 'faceted' ? { levels: ['hull_mid', 'hull_far'] } : {}) }] }); // (a faceted doc: hull levels, core/hulllod.js)
      Object.assign(p, { preview: true, save() {}, build: () => this.build(), built: () => this.built(), watcher: () => this.watcher(), glb: (r, o) => this.glb(r, o) });
      this._preview = { hash: h, forge: p };
    }
    return this._preview.forge;
  }
  // the levels as the export's report gives them (glbinfo's lods), for a doc with or without add_lods (preview)
  async lodLevels() {
    const p = this.lodPreview(), built = await this.build(), L = await makeLods(p.state, built);
    return [{ level: 0, tris: built.stats?.tris ?? built.parts.reduce((a, q) => a + q.indices.length / 3, 0) }, ...L.map((x) => ({ level: x.level, ratio: x.ratio, tris: x.tris, ...(x.hull ? { hull: x.hull, verts: x.verts } : {}), deviation: x.dev, ...(x.notes ? { notes: x.notes } : {}) }))];
  }
  summary() {
    const { bones } = resolveBones(this.state);
    return {
      doc: this.name, ops: this.doc.ops.length, hash: this.hash(), template: this.state.template || null,
      bones: bones.map((b) => ({ name: b.name, parent: b.parent, head: rv(b.head), tail: rv(b.tail),
        ...(b.joint ? { joint: { ...b.joint, ...(b.joint.axis != null ? { axisWorld: rv(axisOf(b)) } : {}) } } : {}),
        ...(b.control ? { control: true } : {}), ...(b.ik ? { ik: b.ik.name } : {}), ...(b.aim ? { aim: b.aim.name } : {}),
        ...(b.role ? { role: b.role } : {}), ...(b.spring ? { spring: b.spring } : {}) })),
      ...(bones.some((b) => b.ik || b.aim) ? { constraints: bones.filter((b) => b.ik || b.aim).flatMap((b) => [b.ik && { kind: 'ik', ...b.ik, tip: rv(b.ik.tip) }, b.aim && { kind: 'aim', ...b.aim }].filter(Boolean)) } : {}),
      ...(bones.some((b) => b.track) ? { tracks: bones.filter((b) => b.track).map((b) => ({ name: b.track.name, frame: b.track.frame, drive: b.track.drive, links: b.track.links.length, first: b.track.links[0], pulleys: b.track.pulleys.map((q) => q.bone) })) } : {}),
      shapes: this.state.shapes.map((s) => ({ id: s.id, kind: s.kind, group: s.group || 'body', mode: s.mode || 'add', bone: s.bone || null, color: s.color || null, ...(s.material ? { material: s.material } : {}) })),
      // add_building makes hundreds of solids: list them per bone instead
      ...(this.state.solids.length > 200 ? { solidsByBone: Object.fromEntries(Object.entries(this.state.solids.reduce((m, s) => { m[s.bone || '(none)'] = (m[s.bone || '(none)'] || 0) + 1; return m; }, {}))), solids: `${this.state.solids.length} solids (listed per bone in solidsByBone)` }
        : { solids: this.state.solids.map((s) => ({ name: s.name, bone: s.bone, color: s.color || null, ...(s.material ? { material: s.material } : {}) })) }),
      ...(this.state.buildings?.length ? { buildings: this.state.buildings.map(({ proxy, chunks, ...b }) => ({ ...b, chunks: chunks.length })) } : {}),
      ...(Object.keys(this.state.materials || {}).length ? { materials: this.state.materials } : {}),
      ...(this.state.morphs?.length ? { morphs: this.state.morphs.map((m) => m.name) } : {}),
      ...(this.state.marks?.length ? { marks: this.state.marks.map((m) => ({ id: m.id, on: m.on, kind: m.kind, color: m.color || null })) } : {}),
      // sockets at the bind pose; a surface socket shows its joint point until a build has found the skin
      ...(this.state.sockets?.length ? { sockets: resolveSockets(this.state, bones, this._build?.hash === this.hash() ? this._build.result.parts : null).map((x) => ({ name: x.name, bone: x.bone, position: x.position, rotation: x.rotation, ...(x.notes ? { notes: x.notes } : {}) })) } : {}),
      clips: this.state.clips.map((c) => c.name),
      // each clip's length and loop (a procedural clip stores no duration: its kind and speed give it)
      clipInfo: this.state.clips.map((c) => { let d = c.duration; try { d ??= clipSampler(c, bones).duration; } catch { /* reported by the build */ } return { name: c.name, duration: d == null ? null : +d.toFixed(4), loop: c.loop !== false, ...(c.procedural ? { procedural: c.procedural } : {}), ...(c.ground?.speed ? { way: c.way, metresPerSecond: c.ground.speed } : {}) }; }),
      weightEdits: this.state.weightEdits.length,
      settings: this.state.settings,
    };
  }
}
