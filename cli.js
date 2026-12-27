#!/usr/bin/env node
// rig-forge CLI (also the package's one bin: `npx -y rig-forge <command>`).
//   rig-forge setup [--yes]                                        guided first run: browser + add to Claude Desktop/Cursor/LM Studio
//   rig-forge feedback [--no-models] [--yes]                       a few questions, then one zip to send back (report, AI notes, logs)
//   rig-forge mcp                                                  run the MCP server on stdio (what an AI client launches)
//   rig-forge viewer [--port 8480]                                 open the viewer in the browser (starts one unless one is running)
//   rig-forge serve [--port 8480]                                  run the viewer server only
//   rig-forge doctor [--render]                                    check Node, work folder, browser, sharp; --render does a real one
//   rig-forge install-browser [--force]                            download chrome-headless-shell for renders (if no Chrome/Edge)
//   rig-forge config [claude-desktop|claude-code|cursor|vscode|gemini|antigravity|lm-studio] [--lite]   print the MCP client config
//   rig-forge build <file.rig.json> [--out out/] [--no-flex] [--meta]   build + check + export GLB (+ check JSON; + <doc>.meta.json with a contract or --meta)
//     --no-flex skips only the skinned-skin tests (leaks, flex, clip stretch); mechanical checks + mech_audit still run
//   rig-forge deconstruct <mesh> [name] [--detail low|medium|high] [--target 0.95] [--budget 10] [--details 16] [--boards|--no-boards] [--workers 4] [--res 64] [--parts 24] [--rig auto|parts|source|none] ...   a finished mesh (stl/glb/obj/ply/fbx) -> the ops that rebuild it
//   rig-forge template <doc|file.rig.json> [--size 1024] [--layout views|paper|cube] [--out dir]   paint template PNGs (pictures of the model to paint over; paper/cube: its outside unfolded)
//   rig-forge paint <doc> <painted.png> [--name tex] [--mix 1] [--keep-lines] [--no-align] [--shift x,y] [--scale s|sx,sy] [--rotate deg]
//                                                                       painted template -> settings.paintTexture
//   rig-forge paint <doc> --shift x,y [--scale ..] [--rotate ..] [--reset]   move the last import's paint by hand
//   rig-forge papercraft <doc|file.rig.json> [--tris 600] [--size 2048] [--split region|none] [--no-tabs] [--no-numbers]
//                                                                  paper model sheet (core/papercraft.js)
//   rig-forge import <file.rig.json> [name]                        copy a doc into the models folder (editable by MCP/viewer)
//   rig-forge ops [name...]                                        print op docs
//   rig-forge project build [dir|file] [--only a,b] [--changed] [--no-gen] [--install] [--force] [--no-flex]
//                                                                  generate, build, check, measure (and install) every doc of a
//                                                                  rig-forge.project.json, one at a time; prints the hand-over table
//   rig-forge renders [doc] [file.png ...]                         list renders with the doc hash they show; stale ones marked
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createRequire } from 'node:module';
import { ROOT, HOME, MODELS, DEV, ensureModels } from './core/paths.js';

const [cmd, ...args] = process.argv.slice(2);
const flag = (f) => args.includes(f);
const opt = (f, d) => { const i = args.indexOf(f); return i >= 0 ? args[i + 1] : d; };
const VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
const USAGE = `rig-forge ${VERSION}: AI-first 3D modeling + rigging (JSON op log -> skinned GLB), driven over MCP.

  rig-forge setup                    start here: checks this machine, adds Rig Forge to your AI apps
  rig-forge feedback                 after trying it: answer a few questions, get one zip to send back
  rig-forge mcp                      run the MCP server on stdio (your AI client launches this)
  rig-forge config [client] [--lite] print the config to paste into an MCP client
                                     clients: claude-desktop claude-code cursor vscode gemini antigravity lm-studio
  rig-forge doctor [--render]        check this machine (--render does a real headless render)
  rig-forge install-browser          download chrome-headless-shell for renders (only if no Chrome/Edge/Chromium)
  rig-forge viewer [--port 8480]     open the live viewer in your browser (starts it if needed)
  rig-forge serve [--port 8480]      run the viewer server only
  rig-forge build <doc.rig.json> [--out out] [--no-flex]
  rig-forge import <doc.rig.json> [name]
  rig-forge template <doc> [--size 1024]   pictures of the model (front, back, sides, top, underneath, face) to paint over
  rig-forge paint <doc> <painted.png>      use the painted template as the model's base colour
  rig-forge papercraft <doc> [--tris 600]  a paper model kit: few big pieces, folds, numbered glue tabs
  rig-forge ops [op names]
  rig-forge project build [dir] [--only a,b] [--changed] [--no-gen] [--install]
                                     build a whole rig-forge.project.json, one doc at a time; hand-over table
  rig-forge renders [doc]            list renders and whether the doc changed since

Work folder: ${HOME}  (models in ${MODELS}; set RF_HOME or RF_MODELS to move it)`;

if (cmd === 'mcp') {
  await import('./mcp/server.js'); // stdio JSON-RPC: print nothing else to stdout from here on
} else if (cmd === 'serve') {
  const { startServer } = await import('./server.js');
  await startServer(Number(opt('--port', process.env.RF_PORT || 8480)));
} else if (cmd === 'viewer') {
  // open the viewer in the browser; start one first unless a Rig Forge viewer (yours or an AI app's) already answers
  const port = Number(opt('--port', process.env.RF_PORT || 8480)), url = `http://localhost:${port}/`;
  const isViewer = async () => { try { const r = await fetch(`${url}api/docs`, { signal: AbortSignal.timeout(2000) }); return r.ok && Array.isArray(await r.json()); } catch { return false; } };
  let mine = null;
  if (!(await isViewer())) {
    const { startServer } = await import('./server.js');
    try { mine = await startServer(port); }
    catch (e) { if (e.code === 'EADDRINUSE') { console.error(`port ${port} is taken by something that is not a Rig Forge viewer: try rig-forge viewer --port 8481`); process.exit(1); } throw e; }
  }
  const { openUrl } = await import('./cli/open.js');
  openUrl(url);
  console.log(mine ? `Rig Forge viewer at ${url} (models in ${MODELS}). Leave this window open while you use it; close it to stop.` : `opened ${url} (a viewer was already running)`);
  if (!mine) setTimeout(() => process.exit(0), 300);
} else if (cmd === 'install-browser') {
  const { installBrowser } = await import('./cli/browser.js');
  await installBrowser({ force: flag('--force') });
} else if (cmd === 'setup') {
  const { setup } = await import('./cli/setup.js');
  await setup({ yes: flag('--yes') });
  setTimeout(() => process.exit(process.exitCode || 0), 50);
} else if (cmd === 'feedback') {
  const { feedback } = await import('./cli/feedback.js');
  await feedback({ models: flag('--no-models') ? false : flag('--models') ? true : null, yes: flag('--yes') });
} else if (cmd === 'doctor') {
  process.exitCode = await doctor({ render: flag('--render') });
} else if (cmd === 'config') {
  const { printConfig } = await import('./cli/setup.js');
  printConfig(args.find((a) => !a.startsWith('--')), flag('--lite'));
} else if (cmd === 'build') {
  const { Forge } = await import('./core/forge.js');
  const src = args[0];
  const doc = JSON.parse(fs.readFileSync(src, 'utf8'));
  const name = doc.name || path.basename(src).replace(/\.rig\.json$|\.json$/, '');
  const out = opt('--out', 'out');
  fs.mkdirSync(out, { recursive: true });
  const t0 = Date.now();
  const forge = new Forge(name, doc);
  const built = await forge.build();
  const t1 = Date.now();
  const rep = await forge.check({ flex: !flag('--no-flex') });
  const t2 = Date.now();
  // --scale 2.5: the finished model at another size; --textures-as jpeg: smaller baked textures (as export_glb)
  const ro = { ...(opt('--scale') != null ? { scale: Number(opt('--scale')) } : {}), ...(opt('--textures-as') ? { textureFormat: opt('--textures-as') } : {}) };
  const info = {}, glb = await forge.glb(info, ro);
  fs.writeFileSync(path.join(out, `${name}.glb`), glb);
  fs.writeFileSync(path.join(out, `${name}.check.json`), JSON.stringify(rep, null, 1));
  if (info.destruction) fs.writeFileSync(path.join(out, `${name}.chunks.json`), JSON.stringify(info.destruction, null, 1));
  // the measured game metadata: with a contract (the GLB carries it too), or on request (--meta)
  if (rep.meta || flag('--meta')) fs.writeFileSync(path.join(out, `${name}.meta.json`), JSON.stringify(rep.meta || await forge.meta(), null, 1));
  if (forge.state.lods && forge.state.lods.files !== false) for (let n = 1; n <= forge.state.lods.levels.length; n++) fs.writeFileSync(path.join(out, `${name}_LOD${n}.glb`), await forge.lodGlb(n, null, ro));
  const pace = await forge.pace(ro.scale ?? 1).catch(() => ({}));
  console.log(JSON.stringify({ name, ...(Object.keys(pace).length ? { pace } : {}), build_ms: t1 - t0, check_ms: t2 - t1, glb_kb: Math.round(glb.byteLength / 1024), score: rep.score, ...(rep.contract ? { contract: { pass: rep.contract.pass, passed: rep.contract.passed, total: rep.contract.total, fails: rep.contract.lines.filter((l) => !l.pass) } } : {}), stats: built.stats, ...(rep.lowpoly ? { lowpoly: { ...rep.lowpoly, parts: undefined } } : {}), problems: rep.problems, flexTop: rep.flex?.slice(0, 5) }, null, 1));
} else if (cmd === 'deconstruct') {
  // a finished mesh -> the ops that rebuild it (core/deconstruct.js)
  const { deconstructDoc } = await import('./core/deconstruct.js');
  const file = args[0], name = args[1] && !args[1].startsWith('--') ? args[1] : undefined;
  if (!file) { console.log('usage: rig-forge deconstruct <mesh.stl|glb|gltf|obj|ply|fbx> [name] [--res 64] [--parts 24] [--split 0.9] [--merge 0.005] [--shapes 48] [--style auto|flesh|solid] [--rig auto|parts|source|none] [--up auto|y|z|x] [--unit auto|m|cm|mm|in] [--height m] [--yaw deg] [--no-mirror] [--no-carve] [--plates|--no-plates] [--symmetry|--no-symmetry] [--no-paint] [--replace] [--dry] [--json]'); process.exit(1); }
  const num = (f) => (opt(f) != null ? Number(opt(f)) : undefined);
  const o = { name, replace: flag('--replace'), dry: flag('--dry'), res: num('--res'), maxParts: num('--parts'), split: num('--split'), merge: num('--merge'), maxShapes: num('--shapes'), style: opt('--style'), rig: opt('--rig'), up: opt('--up'), unit: opt('--unit') && !Number.isNaN(Number(opt('--unit'))) ? Number(opt('--unit')) : opt('--unit'), height: num('--height'), yaw: num('--yaw'), ...(flag('--no-mirror') ? { mirror: false } : {}), ...(flag('--no-carve') ? { subtract: false } : {}), ...(flag('--plates') ? { plates: true } : flag('--no-plates') ? { plates: false } : {}), ...(flag('--no-paint') ? { paint: false } : {}), ...(flag('--boards') ? { boards: true } : flag('--no-boards') ? { boards: false } : {}), ...(flag('--symmetry') ? { symmetry: true } : flag('--no-symmetry') ? { symmetry: false } : {}), detail: opt('--detail'), target: num('--target'), budget: num('--budget'), details: num('--details'), workers: num('--workers'), ...(flag('--no-surface') ? { surface: false } : {}) };
  for (const k of Object.keys(o)) if (o[k] === undefined) delete o[k];
  const r = await deconstructDoc(file, o);
  console.log(flag('--json') ? JSON.stringify(r.report, null, 1) : r.text);
  console.log(`
${r.doc ? `doc   ${r.doc}
` : ''}diff  ${r.diff}  (grey = both, red = missing, blue = extra)`);
} else if (cmd === 'papercraft') {
  // the outside as a few big pieces joined by folds, numbered glue tabs (core/papercraft.js)
  const { writePapercraft } = await import('./core/papercraft.js');
  const { openDoc, Forge } = await import('./core/forge.js');
  const src = args.find((x, i) => !x.startsWith('--') && !(i && ['--tris', '--size', '--out', '--split'].includes(args[i - 1])));
  if (!src) { console.log('usage: rig-forge papercraft <doc|file.rig.json> [--tris 600] [--size 2048] [--split region|none] [--no-tabs] [--no-numbers] [--out dir]'); process.exit(1); }
  const forge = src.endsWith('.json') ? new Forge(path.basename(src).replace(/\.rig\.json$|\.json$/, ''), JSON.parse(fs.readFileSync(src, 'utf8'))) : openDoc(src);
  const r = await writePapercraft(forge, { outDir: opt('--out', path.join(MODELS, 'papercraft')), tris: Number(opt('--tris', 600)), size: Number(opt('--size', 2048)), split: opt('--split', 'region'), tabs: !flag('--no-tabs'), numbers: !flag('--no-numbers') });
  const s = r.stats;
  console.log(`${s.pieces} pieces from ${s.tris} paper triangles (model ${s.sourceTris}): ${s.folds} folds, ${s.cuts} glued edges, ${s.tabs} tabs; ${Math.round(s.ms / 100) / 10} s`);
  console.log(`printed 19 cm wide: ${s.printed19cm.heightCm} cm tall. Pieces: ${r.pieces.map((p) => `${p.name} (${p.tris})`).join(', ')}`);
  if (s.dropped.length) console.log(`printed, not built (too small to cut): ${s.dropped.length} parts`);
  for (const [k, f] of Object.entries(r.files)) console.log(`${k.padEnd(7)} ${f}`);
} else if (cmd === 'template' || cmd === 'paint') {
  // paint template: the outside of the model unfolded flat, each part a colour and named (core/template.js);
  // paint: a painted copy of it becomes the doc's base colour (settings.paintTexture)
  const { writeTemplate, writeColoring, importPaint, adjustPaint } = await import('./core/template.js');
  const { openDoc, Forge } = await import('./core/forge.js');
  const pos = args.filter((x, i) => !x.startsWith('--') && !(i && ['--size', '--out', '--name', '--mix', '--layout', '--tris', '--line-width', '--line-opacity', '--paper', '--gap', '--shift', '--scale', '--rotate'].includes(args[i - 1])));
  const adjOpt = () => { // --shift x,y (% of the page / sheet) --scale s | sx,sy --rotate deg
    const a = {}, sh = opt('--shift'), sc = opt('--scale'), ro = opt('--rotate');
    if (sh) { const [x, y = 0] = sh.split(',').map(Number); a.x = x; a.y = y; }
    if (sc) { const [x, y = x] = sc.split(',').map(Number); a.scaleX = x; a.scaleY = y; }
    if (ro) a.rotate = Number(ro);
    return Object.keys(a).length ? a : null;
  };
  if (!pos[0] || (cmd === 'paint' && !pos[1] && !adjOpt() && !flag('--reset'))) { console.log('usage: rig-forge template <doc|file.rig.json> [--size 1024] [--layout views|paper|cube] [--tris 600] [--out dir]\n         coloring page: [--no-names] [--line-width px] [--line-opacity 0..1] [--paper letter|a4|none] [--gap inches] [--no-rotate] [--coloring-only: redraw just that page]\n       rig-forge paint <doc> <painted.png> [--name tex] [--mix 1] [--keep-lines] [--no-align] [--shift x,y] [--scale s|sx,sy] [--rotate deg]\n       rig-forge paint <doc> [--shift x,y] [--scale s|sx,sy] [--rotate deg] [--reset]   (move the last import\'s paint by hand: % of the page, +x right, +y down)'); process.exit(1); }
  const fromFile = pos[0].endsWith('.json');
  const forge = fromFile ? new Forge(path.basename(pos[0]).replace(/\.rig\.json$|\.json$/, ''), JSON.parse(fs.readFileSync(pos[0], 'utf8'))) : openDoc(pos[0]);
  const outDir = opt('--out', path.join(MODELS, 'templates'));
  const cOpts = { names: flag('--no-names') ? false : undefined, lineWidth: opt('--line-width') ? Number(opt('--line-width')) : undefined, opacity: opt('--line-opacity') ? Number(opt('--line-opacity')) : undefined, paper: opt('--paper') || undefined, gap: opt('--gap') ? Number(opt('--gap')) : undefined, rotate: flag('--no-rotate') ? false : undefined };
  if (cmd === 'template' && flag('--coloring-only')) {
    const c = await writeColoring(forge.name, outDir, cOpts);
    for (const [k, f] of Object.entries(c.files)) console.log(`${k.padEnd(9)} ${f}`);
    console.log(`${JSON.stringify(c.opts)}, ${c.labels} names${c.print ? `; print page ${c.print.name} ${c.print.orientation}` : ''}`);
  } else if (cmd === 'template') {
    const r = await writeTemplate(forge, { size: Number(opt('--size', 1024)), outDir, layout: opt('--layout', 'views'), tris: Number(opt('--tris', 600)), coloring: cOpts });
    console.log(`${r.json.charts.length} pieces, ${r.json.legend.length} labels, ${Math.round(r.stats.coverage * 100)}% of the image used`);
    for (const [k, f] of Object.entries(r.files)) console.log(`${k.padEnd(9)} ${f}`);
  } else {
    const r = pos[1] ? await importPaint(forge, pos[1], { name: opt('--name'), mix: Number(opt('--mix', 1)), keepLines: flag('--keep-lines'), align: !flag('--no-align'), adjust: adjOpt(), outDir, texDir: path.join(MODELS, 'textures') })
      : await adjustPaint(forge, { name: opt('--name'), adjust: adjOpt(), reset: flag('--reset'), outDir, texDir: path.join(MODELS, 'textures') });
    console.log(`adjust ${JSON.stringify(r.adjust)}${r.fit ? `; page found in the image (corners moved up to ${r.fit.moved}% of its width)` : ''}; check picture ${path.join(MODELS, 'textures', `${r.op.paintTexture}.check.png`)}`);
    for (const n of r.notes) console.log('note:', n);
    if (fromFile) console.log(`texture ${r.file}\nadd this op to ${pos[0]}: ${JSON.stringify(r.op)}`);
    else {
      const st = forge.state.settings, same = st.textures === 'bake' && st.paintTexture === r.op.paintTexture && (st.paintMix ?? 1) === (r.op.paintMix ?? 1);
      if (!same) { forge.apply(r.op); forge.save(); }
      console.log(`texture ${r.file}\n${same ? 'the doc already uses it' : `applied ${JSON.stringify(r.op)} to '${forge.name}'`}; export the GLB to see it`);
    }
  }
} else if (cmd === 'import') {
  const doc = JSON.parse(fs.readFileSync(args[0], 'utf8'));
  const name = args[1] || doc.name;
  ensureModels();
  fs.writeFileSync(path.join(MODELS, `${name}.rig.json`), JSON.stringify({ ...doc, name }, null, 1));
  console.log('imported', name, '->', MODELS);
} else if (cmd === 'project') {
  const { loadProject, buildProject, buildOne } = await import('./core/project.js');
  const sub = args[0], rest = args.slice(1).filter((x) => !x.startsWith('--') && x !== opt('--only'));
  if (sub === 'one') { // one doc, in this process (buildProject runs this as a child per doc: memory is one model)
    const row = await buildOne(loadProject(args[1]), args[2], { flex: !flag('--no-flex') });
    process.stdout.write('\n@@' + JSON.stringify(row) + '\n');
    process.exit(0);
  } else if (sub === 'build') {
    const P = loadProject(rest[0] || '.');
    console.log(`project '${P.name}': ${P.docs.length} docs${P.gens.size ? `, ${P.gens.size} generators` : ''}, out ${P.outDir}${flag('--install') && P.install?.dir ? `, install ${P.install.dir}` : ''}`);
    const r = buildProject(P, { only: opt('--only') ? opt('--only').split(',') : null, changed: flag('--changed'), gen: !flag('--no-gen'), install: flag('--install'), force: flag('--force'), flex: !flag('--no-flex') });
    console.log('\n' + r.table);
    console.log(`${r.rows.length} docs in ${r.seconds} s -> ${r.files.md}`);
    process.exitCode = r.rows.some((x) => x.error || (x.contract && !x.contract.pass) || x.score < (P.minScore ?? 0)) ? 1 : 0;
  } else console.log('usage: rig-forge project build [dir|rig-forge.project.json] [--only a,b] [--changed] [--no-gen] [--install] [--force] [--no-flex]');
} else if (cmd === 'renders') {
  const { listRenders } = await import('./core/render.js');
  const { openDoc } = await import('./core/forge.js');
  const files = args.filter((x) => x.endsWith('.png')), doc = args.find((x) => !x.endsWith('.png') && !x.startsWith('--')) || null;
  const rows = listRenders({ doc, files: files.length ? files : null, hashOf: (d) => openDoc(d).hash() });
  for (const x of rows) console.log(`${x.stale ? 'STALE  ' : x.stale === false ? 'current' : x.stamped === false ? 'no stamp' : '?      '}  ${x.doc || ''} ${x.hash || ''}${x.stale ? (x.staleBy === 'code' ? ` (drawn by older code ${x.code}; now ${x.currentCode})` : ` (doc is now ${x.current})`) : ''}  ${x.at || ''}  ${x.path}`);
  console.log(`${rows.length} render(s)${rows.some((x) => x.stale) ? `, ${rows.filter((x) => x.stale).length} stale` : ''}`);
} else if (cmd === 'ops') {
  const { opDocs } = await import('./core/ops.js');
  console.log(JSON.stringify(opDocs(args.length ? args : null), null, 1));
} else if (cmd === '--version' || cmd === '-v') {
  console.log(VERSION);
} else {
  console.log(USAGE);
}

// ---------- doctor ----------
async function doctor({ render: doRender }) {
  let bad = 0;
  const line = (ok, what, detail) => { if (ok === false) bad++; console.log(`${ok === false ? 'FAIL' : ok === null ? 'note' : ' ok '}  ${what}${detail ? `: ${detail}` : ''}`); };
  const [maj, min] = process.versions.node.split('.').map(Number);
  line(maj > 20 || (maj === 20 && min >= 9), 'Node', `${process.versions.node} (needs 20.9+)`);
  line(true, 'rig-forge', `${VERSION} at ${ROOT}${DEV ? ' (git checkout: hot reload on)' : ''}`);
  try { ensureModels(); fs.accessSync(MODELS, fs.constants.W_OK); line(true, 'models folder', `${MODELS} (${fs.readdirSync(MODELS).filter((f) => f.endsWith('.rig.json')).length} docs)`); }
  catch (e) { line(false, 'models folder', `${MODELS} not writable (${e.code || e.message}); set RF_HOME`); }
  try { createRequire(import.meta.url)('sharp'); line(true, 'sharp', 'import_texture can read JPEG/WebP/PNG pictures'); }
  catch { line(null, 'sharp', 'not installed: only import_texture needs it (npm i sharp in the rig-forge folder)'); }
  const { findChrome, render, NO_BROWSER, lddMissing, missingLibs } = await import('./core/render.js');
  const chrome = findChrome(), libs = lddMissing(chrome);
  line(chrome ? true : null, 'browser for renders', chrome || NO_BROWSER);
  if (libs.length) line(false, 'browser libraries', missingLibs(chrome, libs.map((l) => `error while loading shared libraries: ${l}:`).join(' ')).message);
  const { Forge } = await import('./core/forge.js');
  const ex = JSON.parse(fs.readFileSync(path.join(ROOT, 'examples', 'robot_arm.rig.json'), 'utf8'));
  try {
    const t0 = Date.now(), f = new Forge('doctor_arm', ex), b = await f.build(), glb = await f.glb();
    line(true, 'build + GLB export', `robot_arm example: ${b.stats.tris} tris, ${Math.round(glb.byteLength / 1024)} KB in ${Date.now() - t0} ms`);
  } catch (e) { line(false, 'build + GLB export', e.stack); }
  if (doRender && chrome) {
    const name = `doctor_${process.pid}`, file = path.join(MODELS, `${name}.rig.json`);
    const { startServer } = await import('./server.js');
    const srv = await startServer(0, { quiet: true });
    try {
      fs.writeFileSync(file, JSON.stringify({ ...ex, name }, null, 1));
      const { openDoc } = await import('./core/forge.js');
      const fg = openDoc(name); await fg.glb();
      const t0 = Date.now(), r = await render(srv.address().port, name, { views: 1, width: 640, height: 480, out: path.join(os.tmpdir(), `${name}.png`), hash: fg.hash() });
      line(true, 'headless render', `${r.png.length} bytes in ${Date.now() - t0} ms -> ${r.path}`);
    } catch (e) { line(false, 'headless render', e.fatal ? e.message : `${e.message}. Try RF_ANGLE=swiftshader, or rig-forge install-browser`); }
    finally { srv.close(); fs.rmSync(file, { force: true }); }
  } else if (doRender) line(null, 'headless render', 'skipped: no browser');
  else line(null, 'headless render', 'not tried (rig-forge doctor --render)');
  console.log(bad ? `\n${bad} problem(s).` : `\nready. Connect an AI: rig-forge config claude-desktop (or claude-code, cursor, vscode, gemini, antigravity, lm-studio)`);
  setTimeout(() => process.exit(bad ? 1 : 0), 50); // the viewer's watchers keep the loop alive
  return bad ? 1 : 0;
}
