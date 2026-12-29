// HTTP server: viewer + JSON API. Also started inside the MCP process so a human can watch the AI work live.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import { ROOT, MODELS, openDoc, listDocs, events, Forge } from './core/forge.js';
import { ensureModels, HOME } from './core/paths.js';
import { opDocs } from './core/ops.js';
import { pickAt } from './core/pick.js';
import { PROVIDERS, listModels, runAgent, usageSummary } from './mcp/agent.js';
import { loadPrices, savePrices, PRICES_AS_OF, PRICES_SOURCE } from './mcp/prices.js';

// ---- the Agent panel: one agent run at a time, its events buffered so a reloaded page catches up
const agent = { run: null, events: [], ctl: null, listeners: new Set() };
function agentEvent(e) {
  agent.events.push(e); if (agent.events.length > 2000) agent.events.shift();
  // a page that reconnects replays the buffer: keep only the last few pictures in it
  const pics = agent.events.filter((x) => x.picture); for (const x of pics.slice(0, -3)) delete x.picture;
  for (const f of agent.listeners) f(e);
}
// the agent endpoints spend API money or local compute: only this viewer's own pages may call them (not another
// website open in the same browser)
const sameSite = (req) => { const o = req.headers.origin; return !o || /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(o); };

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.pdf': 'application/pdf', '.glb': 'model/gltf-binary' };
// three may be hoisted next to rig-forge (npx / npm i -g), not inside it: ask Node where it is
const THREE = (() => { // three's "exports" hide package.json: resolve its entry and climb to the package folder
  let d = path.dirname(createRequire(import.meta.url).resolve('three'));
  while (!fs.existsSync(path.join(d, 'package.json')) || JSON.parse(fs.readFileSync(path.join(d, 'package.json'), 'utf8')).name !== 'three') {
    const up = path.dirname(d); if (up === d) throw new Error("can't find the three package folder"); d = up;
  }
  return d + path.sep;
})();
const STATIC = [['/node_modules/three/', THREE], ['/', path.join(ROOT, 'web/')]];

function send(res, code, body, type = 'application/json') {
  res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store' });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) || body instanceof Uint8Array ? body : JSON.stringify(body));
}
const readBody = (req) => new Promise((ok, bad) => {
  let s = ''; req.on('data', (d) => { s += d; if (s.length > 4e6) bad(new Error('body too large')); });
  req.on('end', () => { try { ok(s ? JSON.parse(s) : {}); } catch (e) { bad(e); } });
});

// a request body as bytes (an uploaded image), refused past max
const readRaw = (req, max) => new Promise((ok, bad) => {
  const ch = []; let n = 0;
  req.on('data', (d) => { n += d.length; if (n > max) { bad(new Error(`body over ${Math.round(max / 1e6)} MB`)); req.destroy(); } else ch.push(d); });
  req.on('end', () => ok(Buffer.concat(ch))); req.on('error', bad);
});
// what template a doc has: none, or its size / layout / pieces / legend, whether the model changed since (stale), and
// a time stamp the viewer adds to the image URLs so a remade template is fetched again
function templateInfo(fg, FILES) {
  const st = fg.state.settings, paint = st.paintTexture ? { texture: st.paintTexture, mix: st.paintMix ?? 1 } : null; // (what the doc paints with now)
  if (paint) { // (+ how it was taken out of its image: printed page or not, the page fit, the hand adjustment; adjustable if the image was kept)
    const tex = path.join(MODELS, 'textures'), pj = path.join(tex, `${st.paintTexture}.paint.json`);
    try {
      const m = JSON.parse(fs.readFileSync(pj, 'utf8')), ck = path.join(tex, `${st.paintTexture}.check.png`);
      Object.assign(paint, { printed: !!m.printed, adjust: m.adjust || null, fit: m.fit ? { moved: m.fit.moved, score: m.fit.score, score0: m.fit.score0 } : null, adjustable: !!m.image && fs.existsSync(path.join(tex, m.image)), checkStamp: fs.existsSync(ck) ? Math.round(fs.statSync(ck).mtimeMs) : 0 });
    } catch {}
  }
  if (!fs.existsSync(FILES.json)) return { exists: false, paint };
  const j = JSON.parse(fs.readFileSync(FILES.json, 'utf8'));
  return { exists: true, size: j.size, layout: j.layout || 'cube', tris: j.tris || null, made: j.made || null, stale: j.hash !== fg.hash(), pieces: j.charts?.length || 0,
    legend: (j.legend || []).map((l) => ({ label: l.label, color: l.color, share: l.share })), stamp: Math.round(Math.max(fs.statSync(FILES.template).mtimeMs, fs.existsSync(FILES.coloring) ? fs.statSync(FILES.coloring).mtimeMs : 0)), coloring: j.coloring || null, print: j.print || null, kinds: Object.keys(FILES).filter((k) => fs.existsSync(FILES[k])), paint };
}

// ---- Docs opened from a file (the viewer's Open file / drop): built from memory under a name of their own, not written
// to the models folder until the viewer's "Save to my models" (POST /api/doc/<name>/save). Editing tools that would
// write the doc (edit, undo, paint, templates) refuse them until then. The newest 8 are kept.
const previews = new Map(); // name -> Forge with save() switched off
const docOf = (name, o) => previews.get(name) || openDoc(name, o);
const docFile = (n) => path.join(MODELS, `${n}.rig.json`);
function openPreview(wanted, doc) {
  if (!doc || !Array.isArray(doc.ops)) throw new Error('not a Rig Forge doc: a .rig.json file has an "ops" list');
  const base = String(wanted || doc.name || 'dropped').replace(/\.rig\.json$|\.json$/i, '').replace(/[^\w.-]+/g, '_').slice(0, 56) || 'dropped';
  const same = (ops) => JSON.stringify(ops) === JSON.stringify(doc.ops);
  for (let k = 0; k < 50; k++) {
    const name = k ? `${base}_file${k > 1 ? k : ''}` : base;
    if (fs.existsSync(docFile(name))) { // the same doc is already saved: open that one
      try { if (same(JSON.parse(fs.readFileSync(docFile(name), 'utf8')).ops)) return { name, preview: false }; } catch {}
      continue;
    }
    const had = previews.get(name);
    if (had && !same(had.doc.ops)) continue;
    const fg = had || new Forge(name, { ...doc, name });
    fg.save = () => {}; fg.preview = true;
    previews.delete(name); previews.set(name, fg);
    while (previews.size > 8) previews.delete(previews.keys().next().value);
    return { name, preview: true, ops: fg.doc.ops.length };
  }
  throw new Error(`too many docs called '${base}' already`);
}
// GLB files exported into <home>/out (export_glb, rig-forge build): the viewer's model list shows them next to the docs.
// LOD side files (<name>_LOD<n>.glb) are left out: their full model lists them.
const OUT = path.join(HOME, 'out');
function listGlbs() {
  if (!fs.existsSync(OUT)) return [];
  return fs.readdirSync(OUT).filter((f) => /\.glb$/i.test(f) && !/_LOD\d+\.glb$/i.test(f)).map((f) => {
    const st = fs.statSync(path.join(OUT, f));
    return { name: f.replace(/\.glb$/i, ''), file: f, bytes: st.size, modified: st.mtime.toISOString() };
  }).sort((a, b) => b.modified.localeCompare(a.modified));
}

// Watch the models dir so edits from another process (MCP, CLI, a text editor) reach open viewers.
let watching = false;
function watchModels() {
  if (watching) return; watching = true;
  ensureModels();
  const last = new Map();
  fs.watch(MODELS, (ev, f) => {
    if (!f || !f.endsWith('.rig.json')) return;
    const name = f.replace(/\.rig\.json$/, ''), now = Date.now();
    if (now - (last.get(name) || 0) < 150) return;
    last.set(name, now);
    setTimeout(() => { try { const fg = openDoc(name); events.emit('change', { doc: name, ops: fg.doc.ops.length, hash: fg.hash() }); } catch {} }, 60);
  });
}

export function handler() {
  return async (req, res) => {
    const url = new URL(req.url, 'http://x');
    const p = url.pathname;
    try {
      if (p === '/api/docs') return send(res, 200, listDocs());
      if (p === '/api/glbs') return send(res, 200, listGlbs());
      let g = /^\/api\/glbfile\/([^/]+)$/.exec(p);
      if (g) {
        const f = decodeURIComponent(g[1]);
        if (!/^[\w .()+-]+\.glb$/i.test(f) || !fs.existsSync(path.join(OUT, f))) return send(res, 404, { error: `no exported file '${f}'` });
        return send(res, 200, fs.readFileSync(path.join(OUT, f)), MIME['.glb']);
      }
      // a .rig.json opened in the viewer from the user's computer: {name (its file name), doc} -> the name it opens under
      if (p === '/api/open' && req.method === 'POST') {
        if (!sameSite(req)) return send(res, 403, { error: 'opening files answers this viewer only' });
        const b = await readBody(req);
        return send(res, 200, openPreview(b.name, b.doc));
      }
      if (p.startsWith('/api/agent/')) {
        if (!sameSite(req)) return send(res, 403, { error: 'agent endpoints answer this viewer only' });
        const what = p.slice('/api/agent/'.length);
        if (what === 'providers') return send(res, 200, { providers: Object.fromEntries(Object.entries(PROVIDERS).map(([k, v]) => [k, { label: v.label, key: v.key, vision: v.vision, profile: v.profile, models: v.models || [] }])), prices: loadPrices(), pricesAsOf: PRICES_AS_OF, pricesSource: PRICES_SOURCE, running: agent.run });
        if (what === 'models' && req.method === 'POST') { const b = await readBody(req); return send(res, 200, await listModels(b.provider, { key: b.key, base: b.base })); }
        if (what === 'usage') return send(res, 200, usageSummary({ since: url.searchParams.get('since') }));
        if (what === 'prices' && req.method === 'PUT') { const b = await readBody(req); return send(res, 200, { prices: savePrices(b.prices) }); }
        if (what === 'stop' && req.method === 'POST') { agent.ctl?.abort(); return send(res, 200, { ok: true }); }
        if (what === 'run' && req.method === 'POST') {
          if (agent.run) return send(res, 409, { error: `an agent is already running (${agent.run.model} on '${agent.run.doc}'): stop it first` });
          const b = await readBody(req);
          if (!b.task || !String(b.task).trim()) return send(res, 400, { error: 'say what to build (task)' });
          if (!/^[\w.-]+$/.test(b.doc || '')) return send(res, 400, { error: 'doc: a model name (letters, digits, _ . -)' });
          agent.events = []; agent.ctl = new AbortController();
          agent.run = { provider: b.provider, model: b.model, doc: b.doc, started: new Date().toISOString() };
          runAgent({ provider: b.provider, model: b.model, key: b.key, base: b.base || undefined, doc: b.doc, task: String(b.task), profile: b.profile || undefined,
            steps: Math.max(1, Math.min(200, Number(b.steps) || 40)), vision: b.vision, savedBases: b.savedBases !== false, replyLevel: ['auto', 'light', 'medium', 'full'].includes(b.replyLevel) ? b.replyLevel : undefined, fresh: !!b.fresh, signal: agent.ctl.signal, onEvent: agentEvent })
            .catch((e) => agentEvent({ type: 'error', text: e.message }))
            .finally(() => { agent.run = null; agent.ctl = null; agentEvent({ type: 'idle' }); });
          return send(res, 200, { ok: true, run: agent.run });
        }
        if (what === 'stream') {
          res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
          const on = (e) => res.write(`data: ${JSON.stringify(e)}\n\n`);
          for (const e of agent.events) on(e);
          agent.listeners.add(on);
          const ka = setInterval(() => res.write(': ka\n\n'), 20000);
          req.on('close', () => { agent.listeners.delete(on); clearInterval(ka); });
          return;
        }
        return send(res, 404, { error: 'unknown agent action' });
      }
      if (p === '/api/ops') return send(res, 200, opDocs());
      if (p === '/api/events') {
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
        res.write(': hi\n\n');
        const on = (e) => res.write(`data: ${JSON.stringify(e)}\n\n`);
        events.on('change', on);
        const ka = setInterval(() => res.write(': ka\n\n'), 20000);
        req.on('close', () => { events.off('change', on); clearInterval(ka); });
        return;
      }
      let m = /^\/api\/doc\/([\w.-]+)(?:\/(\w+))?$/.exec(p);
      if (m) {
        const [, name, action] = m;
        // a doc opened from a file: "Save to my models" writes it; until then nothing may write it
        if (previews.has(name) && req.method === 'POST' && action === 'save') {
          if (!sameSite(req)) return send(res, 403, { error: 'saving answers this viewer only' });
          if (fs.existsSync(docFile(name))) return send(res, 409, { error: `a doc called '${name}' is already in your models` });
          const fg = previews.get(name);
          delete fg.save; fg.preview = false; ensureModels(); fg.save(); previews.delete(name); // (Forge.prototype.save: the file, the cache, the change event)
          return send(res, 200, { ok: true, name, file: docFile(name) });
        }
        if (previews.has(name) && req.method !== 'GET' && action !== 'pick') return send(res, 409, { error: `'${name}' was opened from a file and is not in your models yet: save it to your models first` });
        if (req.method === 'POST' && action === 'ops') {
          const body = await readBody(req);
          const fg = openDoc(name, { create: true });
          const results = fg.apply(body.ops || []);
          const built = await fg.build();
          return send(res, 200, { ok: true, results, stats: built.stats, warnings: built.warnings, hash: fg.hash() });
        }
        if (req.method === 'PUT' && !action) {
          const body = await readBody(req);
          const fg = openDoc(name, { create: true });
          fg.setOps(body.ops || []);
          return send(res, 200, { ok: true, hash: fg.hash() });
        }
        // the viewer's edit mode: what is at a point (bind pose), and ops applied all-or-nothing with a build + check
        // (a change that breaks the build is refused and the doc stays as it was)
        if (req.method === 'POST' && action === 'pick') {
          const body = await readBody(req), fg = docOf(name);
          if (!body.name && (!Array.isArray(body.point) || body.point.length !== 3 || body.point.some((v) => typeof v !== 'number'))) return send(res, 400, { error: 'point: [x, y, z] (or name: a solid)' });
          return send(res, 200, pickAt(fg.state, await fg.build(), body.point, { part: body.part || null, name: body.name || null }) || { kind: 'none' });
        }
        if (req.method === 'POST' && action === 'edit') {
          if (!sameSite(req)) return send(res, 403, { error: 'edits answer this viewer only' });
          const body = await readBody(req), fg = openDoc(name, { create: !!body.create });
          const { results, rep } = await fg.applyChecked(body.ops || [], { flex: false });
          return send(res, 200, { ok: true, results, score: rep.score, problems: rep.problems.filter((p) => p.severity === 'error').map((p) => p.msg).slice(0, 5), hash: fg.hash(), ops: fg.doc.ops.length });
        }
        if (req.method === 'POST' && action === 'undo') {
          const body = await readBody(req);
          const removed = openDoc(name).undo(body.n || 1);
          return send(res, 200, { ok: true, removed });
        }
        // the viewer's Unfold panel: make the paint template (core/template.js writeTemplate, as paint_template does) into
        // <models>/templates/, say what is there, and hand out its PNGs (?dl=1: as a download)
        if (action === 'template' || action === 'templatefile') {
          const fg = docOf(name), dir = path.join(MODELS, 'templates'), base = path.join(dir, `${name}.template`);
          const paperOf = () => { try { return JSON.parse(fs.readFileSync(`${base}.json`, 'utf8')).coloring?.paper || 'letter'; } catch { return 'letter'; } };
          const FILES = { template: `${base}.png`, labels: `${base}_labels.png`, look: `${base}_look.png`, legend: `${base}_legend.png`, coloring: `${base}_coloring.png`, print: `${base}_coloring_${paperOf()}.png`, printpdf: `${base}_coloring_${paperOf()}.pdf`, json: `${base}.json` };
          // (the doc's paint as taken out of its image, outlines over it: core/template.js importPaint)
          if (fg.state.settings.paintTexture) FILES.check = path.join(MODELS, 'textures', `${fg.state.settings.paintTexture}.check.png`);
          // ?coloring=1: only redraw the coloring book page with { names, lineWidth, opacity } (quick, no rebuild)
          if (action === 'template' && req.method === 'POST' && url.searchParams.get('coloring')) {
            if (!sameSite(req)) return send(res, 403, { error: 'templates answer this viewer only' });
            const b = await readBody(req), { writeColoring } = await import('./core/template.js');
            try {
              const c = await writeColoring(name, dir, { names: b.names == null ? undefined : !!b.names, lineWidth: b.lineWidth == null ? undefined : b.lineWidth === 'auto' ? null : Number(b.lineWidth), opacity: b.opacity == null ? undefined : Number(b.opacity), paper: b.paper == null ? undefined : String(b.paper), gap: b.gap == null ? undefined : Number(b.gap), rotate: b.rotate == null ? undefined : !!b.rotate });
              for (const k of ['print', 'printpdf']) FILES[k] = c.files[k === 'print' ? 'print' : 'printPdf'] || FILES[k]; // (the paper may have changed)
              return send(res, 200, { ok: true, coloring: c.opts, names: c.labels, ...templateInfo(fg, FILES) });
            } catch (e) { return send(res, 400, { error: e.message }); }
          }
          if (action === 'templatefile') {
            const kind = url.searchParams.get('kind') || 'template', f = FILES[kind];
            if (!f) return send(res, 400, { error: `kind: ${Object.keys(FILES).join(' | ')}` });
            if (!fs.existsSync(f)) return send(res, 404, { error: `no template for '${name}' yet` });
            const fname = path.basename(f);
            res.writeHead(200, { 'content-type': MIME[path.extname(f)], 'cache-control': 'no-store', ...(url.searchParams.get('dl') ? { 'content-disposition': `attachment; filename="${fname}"` } : {}) });
            return res.end(fs.readFileSync(f));
          }
          if (req.method === 'POST') {
            if (!sameSite(req)) return send(res, 403, { error: 'templates answer this viewer only' });
            const b = await readBody(req), { writeTemplate, LAYOUTS } = await import('./core/template.js');
            const size = Number(b.size) || 1024, layout = b.layout || 'views', tris = Number(b.tris) || 600;
            if (![256, 512, 1024, 2048, 4096].includes(size)) return send(res, 400, { error: 'size: 256, 512, 1024, 2048 or 4096' });
            if (!LAYOUTS.includes(layout)) return send(res, 400, { error: `layout: ${LAYOUTS.join(' | ')}` });
            if (!(tris >= 100 && tris <= 5000)) return send(res, 400, { error: 'tris: 100..5000' });
            const prev = fs.existsSync(FILES.json) ? JSON.parse(fs.readFileSync(FILES.json, 'utf8')).coloring : null; // (a remade template keeps the page's options)
            const t0 = Date.now(); await writeTemplate(fg, { size, outDir: dir, layout, tris, coloring: prev || {} });
            return send(res, 200, { ok: true, ms: Date.now() - t0, ...templateInfo(fg, FILES) });
          }
          return send(res, 200, templateInfo(fg, FILES));
        }
        // the Unfold panel's Import: a painted copy of the template (the image's bytes as the body) becomes the doc's base
        // colour, as import_paint / rig-forge paint do; ?mix=0..1&keepLines=1&name=&align=0 (don't look for the printed page in
        // the image: take it edge to edge). paint=off: stop using the paint.
        if (action === 'paint' && req.method === 'POST') {
          if (!sameSite(req)) return send(res, 403, { error: 'paint imports answer this viewer only' });
          const fg = docOf(name), st = fg.state.settings;
          if (url.searchParams.get('paint') === 'off') {
            if (!st.paintTexture) return send(res, 200, { ok: true, changed: false });
            fg.apply({ op: 'settings', paintTexture: '' });
            return send(res, 200, { ok: true, changed: true, hash: fg.hash() });
          }
          // ?adjust=1 {adjust: {x, y, scaleX, scaleY, scale, rotate}, reset, preview}: move the doc's paint by hand (the image kept at
          // import, taken out again: core/template.js adjustPaint). preview: just the check picture (PNG), nothing saved.
          if (url.searchParams.get('adjust')) {
            const b = await readBody(req), { adjustPaint } = await import('./core/template.js');
            if (!st.paintTexture) return send(res, 400, { error: `${name} has no paint to move: import one first` });
            try {
              const r = await adjustPaint(fg, { name: st.paintTexture, adjust: b.adjust || null, reset: !!b.reset, preview: !!b.preview, outDir: path.join(MODELS, 'templates'), texDir: path.join(MODELS, 'textures') });
              if (b.preview) { res.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'no-store' }); return res.end(r.check); }
              const same = st.textures === 'bake' && st.paintTexture === r.op.paintTexture && (st.paintMix ?? 1) === (r.op.paintMix ?? 1);
              if (!same) fg.apply(r.op);
              return send(res, 200, { ok: true, texture: r.op.paintTexture, adjust: r.adjust, atlasMatches: r.atlasMatches, notes: r.notes, applied: !same, hash: fg.hash() });
            } catch (e) { return send(res, 400, { error: e.message }); }
          }
          const mix = url.searchParams.has('mix') ? Number(url.searchParams.get('mix')) : 1, tex = url.searchParams.get('name') || null;
          if (!(mix >= 0 && mix <= 1)) return send(res, 400, { error: 'mix: 0..1' });
          if (tex && !/^[\w.-]{1,80}$/.test(tex)) return send(res, 400, { error: 'name: letters, digits, _ . -' });
          const bytes = await readRaw(req, 64e6);
          if (bytes.length < 8) return send(res, 400, { error: 'send the painted image as the request body' });
          const { importPaint } = await import('./core/template.js'), os = await import('node:os');
          const tmp = path.join(os.tmpdir(), `rf-paint-${process.pid}-${Date.now()}.img`);
          fs.writeFileSync(tmp, bytes);
          try {
            const r = await importPaint(fg, tmp, { name: tex, mix, keepLines: url.searchParams.get('keepLines') === '1', align: url.searchParams.get('align') !== '0', outDir: path.join(MODELS, 'templates'), texDir: path.join(MODELS, 'textures') });
            const same = st.textures === 'bake' && st.paintTexture === r.op.paintTexture && (st.paintMix ?? 1) === (r.op.paintMix ?? 1);
            if (!same) fg.apply(r.op);
            return send(res, 200, { ok: true, texture: r.op.paintTexture, atlasMatches: r.atlasMatches, notes: r.notes, printed: r.printed, adjust: r.adjust, fit: r.fit ? { moved: r.fit.moved, score: r.fit.score, score0: r.fit.score0 } : null, applied: !same, hash: fg.hash() });
          } finally { fs.rmSync(tmp, { force: true }); }
        }
        const fg = docOf(name);
        if (!action) return send(res, 200, fg.doc);
        if (action === 'summary') return send(res, 200, fg.preview ? { ...fg.summary(), preview: true } : fg.summary()); // (preview: opened from a file, not saved)
        // one version of the model: lod=N (an add_lods level; 0 = full), rig=skinned|rigid|static,
        // vertices=keep|weld|flat (override the doc's settings for this file, like export_glb {rig})
        if (action === 'glb' || action === 'glbinfo') {
          const lod = Number(url.searchParams.get('lod') || 0), vo = { rig: url.searchParams.get('rig') || null, vertices: url.searchParams.get('vertices') || null, textures: url.searchParams.get('textures') || null, textureSize: Number(url.searchParams.get('textureSize')) || null };
          // (a doc with no add_lods previews the default levels: core/forge.js lodPreview, nothing saved)
          const src = fg.lodPreview(), rep = {}, bytes = lod ? await src.lodGlb(lod, rep, vo) : await fg.glb(rep, vo);
          if (action === 'glb') return send(res, 200, Buffer.from(bytes), 'model/gltf-binary');
          // what that export wrote: the viewer's version switcher shows it next to what it counts in the GLB
          const full = {}; if (lod) await fg.glb(full);
          const plan = fg.state.lods ? (lod ? full : rep).lods || null : lod ? { embed: null, coverage: null, levels: await fg.lodLevels() } : null;
          return send(res, 200, { lod, bytes: bytes.length, rig: rep.rig?.rig || vo.rig || fg.state.settings.rig || 'skinned', vertices: rep.vertices?.mode || vo.vertices || fg.state.settings.vertices || 'keep',
            ...(rep.vertices ? { vertexCount: { before: rep.vertices.before, after: rep.vertices.after } } : {}), ...(rep.rig?.draws ? { draws: rep.rig.draws } : {}),
            ...(lod ? { tris: rep.tris, deviation: rep.deviation, proxy: rep.proxy || false } : {}),
            lods: plan && { embed: plan.embed, coverage: plan.coverage, levels: plan.levels.map((L) => ({ level: L.level, tris: L.tris, ...(L.ratio != null ? { ratio: L.ratio } : {}), ...(L.deviation ? { deviation: L.deviation } : {}), ...(L.notes ? { notes: L.notes } : {}) })) },
            proxyLevel: src.state.lods.levels.at(-1) === 'proxy' ? src.state.lods.levels.length : null, levelCount: src.state.lods.levels.length, ...(src.preview ? { lodPreview: true } : {}) });
        }
        // the build as it runs (core/watch.js, web/watch.js): an event stream that ends when this GLB version is ready
        // ({t:'done'}; {t:'cached'} at once when it already is). It starts the build if nothing has; the viewer then
        // fetches /glb as usual and gets the cached file.
        if (action === 'watch') {
          const lod = Number(url.searchParams.get('lod') || 0), vo = { rig: url.searchParams.get('rig') || null, vertices: url.searchParams.get('vertices') || null, textures: url.searchParams.get('textures') || null, textureSize: Number(url.searchParams.get('textureSize')) || null };
          res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
          // (uncork: http corks the socket until the next tick, and a long meshing step blocks the loop: send it now)
          const out = (e) => { if (!res.writableEnded) { res.write(`data: ${JSON.stringify(e)}\n\n`); res.socket?.uncork(); } };
          if (url.searchParams.get('rebuild') === '1') fg.forget();
          const src = lod ? fg.lodPreview() : fg;
          if (src.glbReady(vo, lod)) { out({ t: 'cached', hash: fg.hash() }); return res.end(); }
          // (built already, only this export to make: no replay of the whole build)
          const stop = fg.built() ? (out({ t: 'export' }), () => {}) : fg.watcher().listen(out);
          req.on('close', stop);
          (lod ? src.lodGlb(lod, null, vo) : fg.glb(null, vo)).then(() => out({ t: 'done', hash: fg.hash() }), (e) => out({ t: 'error', msg: e.message }))
            .finally(() => { stop(); res.end(); });
          return;
        }
        if (action === 'check') return send(res, 200, await fg.check({ flex: url.searchParams.get('flex') !== '0' }));
        return send(res, 404, { error: 'unknown action' });
      }
      // static
      // the stroke font is shared: the build makes the letters, the viewer draws the Text tool's ghost from it
      if (p === '/font.js') return send(res, 200, fs.readFileSync(path.join(ROOT, 'core/font.js')), MIME['.js']);
      for (const [prefix, dir] of STATIC) {
        if (!p.startsWith(prefix)) continue;
        let rel = decodeURIComponent(p.slice(prefix.length)) || 'index.html';
        const f = path.normalize(path.join(dir, rel));
        if (!f.startsWith(dir)) return send(res, 403, 'no');
        if (fs.existsSync(f) && fs.statSync(f).isFile()) return send(res, 200, fs.readFileSync(f), MIME[path.extname(f)] || 'application/octet-stream');
      }
      send(res, 404, { error: 'not found' });
    } catch (e) {
      send(res, 400, { error: e.message });
    }
  };
}

export function startServer(port = Number(process.env.RF_PORT || 8480), { quiet = false } = {}) {
  watchModels();
  return new Promise((ok, bad) => {
    const srv = http.createServer(handler());
    srv.once('error', bad);
    srv.listen(port, '127.0.0.1', () => { if (!quiet) console.error(`rig-forge viewer on http://localhost:${srv.address().port}/`); ok(srv); });
  });
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) startServer();
