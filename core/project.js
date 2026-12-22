// Project batch builds: one file declares a faction (or any set of docs) and one command generates, builds, checks,
// measures and installs it, one doc at a time with a memory ceiling, and prints the hand-over table.
//
//   rig-forge.project.json
//   { "name": "eubirds", "prefix": "eu_",
//     "generators": "*.gen.mjs",                 // run (node <file>) from the work folder before building; optional
//     "docs": ["eu_erobin", ...],                // optional: order / subset; default every generator, else every models/<prefix>*.rig.json
//     "models": "models", "out": "out",          // relative to the work folder (RF_HOME); defaults shown
//     "install": { "dir": "C:/game/assets/units", "backup": ".prev.glb.bak", "meta": true },
//     "minScore": 95, "memoryMb": 3072,
//     "contract": { ... },                       // the contract every doc inherits (core/contract.js)
//     "classes": { "building": { "match": ["eu_church", "eu_*table"], "contract": { ... } } },
//     "docsContract": { "eu_church": { ... } }   // per-doc additions (sizes, lanes)
//   }
//
// Contract layers merge in order: project, each matching class, the doc's own `contract` ops, then docsContract.
// Each doc is built in its own child process (`rig-forge project one`), so peak memory is one model and a crash or an
// out-of-memory in one doc is a row in the table, not the end of the run.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { HOME, ROOT } from './paths.js';
import { matcher } from './contract.js';

export const PROJECT_FILE = 'rig-forge.project.json';
const sha = (s) => createHash('sha1').update(s).digest('hex').slice(0, 12);

export function loadProject(where = '.') {
  let file = path.resolve(where);
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, PROJECT_FILE);
  if (!fs.existsSync(file)) throw new Error(`no project file at ${file} (make a ${PROJECT_FILE}: {name, prefix, generators, contract, install})`);
  let P;
  try { P = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { throw new Error(`${file}: not valid JSON (${e.message})`); }
  const dir = path.dirname(file);
  P.file = file; P.dir = dir; P.name ||= path.basename(dir);
  P.modelsDir = path.resolve(HOME, P.models || 'models'); P.outDir = path.resolve(HOME, P.out || 'out');
  // generators: a glob in the project folder (only * and ?), newest docs named after their file: <doc>.gen.mjs
  P.gens = new Map();
  if (P.generators) {
    const is = matcher(P.generators);
    for (const f of fs.readdirSync(dir).sort()) if (is(f)) P.gens.set(f.replace(/\.gen\.mjs$|\.mjs$|\.js$/, ''), path.join(dir, f));
  }
  if (!P.docs) {
    P.docs = P.gens.size ? [...P.gens.keys()] : fs.existsSync(P.modelsDir) && P.prefix ? fs.readdirSync(P.modelsDir).filter((f) => f.startsWith(P.prefix) && f.endsWith('.rig.json')).map((f) => f.replace('.rig.json', '')).sort() : [];
  }
  return P;
}

// The contract ops a doc inherits from its project: [before the doc's ops], [after them]
export function projectContracts(P, doc) {
  const pre = [];
  if (P.contract) pre.push({ op: 'contract', ...P.contract });
  for (const [cls, c] of Object.entries(P.classes || {})) if (matcher(c.match || [])(doc) && c.contract) pre.push({ op: 'contract', class: cls, ...c.contract });
  const post = P.docsContract?.[doc] ? [{ op: 'contract', ...P.docsContract[doc] }] : [];
  return { pre, post };
}

// Build one doc of a project in THIS process: -> the row for the table. Writes <out>/<doc>.glb, .check.json, .meta.json.
export async function buildOne(P, doc, { flex = true } = {}) {
  const { Forge } = await import('./forge.js');
  const src = path.join(P.modelsDir, `${doc}.rig.json`);
  if (!fs.existsSync(src)) throw new Error(`no ${src} (its generator did not write it?)`);
  const raw = JSON.parse(fs.readFileSync(src, 'utf8')), { pre, post } = projectContracts(P, doc);
  const t0 = Date.now(), fg = new Forge(doc, { ...raw, name: doc, ops: [...pre, ...raw.ops, ...post] });
  const built = await fg.build(), t1 = Date.now(), rep = await fg.check({ flex }), t2 = Date.now();
  const info = {}, glb = await fg.glb(info), meta = rep.meta || await fg.meta();
  fs.mkdirSync(P.outDir, { recursive: true });
  fs.writeFileSync(path.join(P.outDir, `${doc}.glb`), glb);
  fs.writeFileSync(path.join(P.outDir, `${doc}.check.json`), JSON.stringify(rep, null, 1));
  fs.writeFileSync(path.join(P.outDir, `${doc}.meta.json`), JSON.stringify(meta, null, 1));
  if (info.destruction) fs.writeFileSync(path.join(P.outDir, `${doc}.chunks.json`), JSON.stringify(info.destruction, null, 1));
  const warns = rep.problems.filter((p) => p.severity !== 'info');
  return {
    doc, score: rep.score, tris: built.stats.tris, bones: built.stats.bones, glbKb: Math.round(glb.byteLength / 1024),
    contract: rep.contract ? { pass: rep.contract.pass, passed: rep.contract.passed, total: rep.contract.total, fails: rep.contract.lines.filter((l) => !l.pass).map((l) => `${l.name}: ${l.value}`) } : null,
    clips: Object.entries(meta.clips || {}).map(([n, c]) => ({ name: n, seconds: c.seconds, loop: c.loop, lowest: c.lowest, span: c.span })),
    size: meta.size, footprint: meta.footprint, points: meta.points, moves: meta.moves || [],
    warnings: warns.map((p) => `${p.code}: ${p.msg}`.slice(0, 300)), infos: rep.problems.length - warns.length,
    ms: { build: t1 - t0, check: t2 - t1, export: Date.now() - t2 }, rssMb: Math.round(process.memoryUsage().rss / 1e6),
  };
}

// What decides whether a doc must be rebuilt: its rig.json, the contract it inherits, and the code version.
function docKey(P, doc) {
  const src = path.join(P.modelsDir, `${doc}.rig.json`);
  let ver = '?'; try { ver = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version; } catch {}
  let stamp = ''; try { for (const d of ['core', 'kit']) for (const f of fs.readdirSync(path.join(ROOT, d))) stamp += fs.statSync(path.join(ROOT, d, f)).mtimeMs; } catch {}
  return sha((fs.existsSync(src) ? fs.readFileSync(src, 'utf8') : '') + JSON.stringify(projectContracts(P, doc)) + ver + stamp);
}

// The whole project. opts: only [docs], changed (skip docs whose inputs did not change), gen (run generators, default
// true), install (copy passing docs to install.dir), force (install failing docs too), flex, log (line printer).
export function buildProject(P, { only = null, changed = false, gen = true, install = false, force = false, flex = true, log = console.log } = {}) {
  const docs = P.docs.filter((d) => !only || only.includes(d));
  if (only) for (const d of only) if (!P.docs.includes(d)) throw new Error(`project '${P.name}' has no doc '${d}' (docs: ${P.docs.join(', ')})`);
  const stateFile = path.join(P.outDir, `${P.name}.project.json`);
  let state = {}; try { state = JSON.parse(fs.readFileSync(stateFile, 'utf8')); } catch {}
  const rows = [], mem = P.memoryMb || 3072, cli = path.join(ROOT, 'cli.js'), t0 = Date.now();
  fs.mkdirSync(P.outDir, { recursive: true });
  for (const doc of docs) {
    const t = Date.now();
    let row;
    try {
      if (gen && P.gens.has(doc)) execFileSync(process.execPath, [P.gens.get(doc)], { cwd: HOME, stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1 << 26 });
      const key = docKey(P, doc);
      if (changed && state[doc]?.key === key && fs.existsSync(path.join(P.outDir, `${doc}.glb`))) row = { ...state[doc].row, cached: true };
      else {
        const s = execFileSync(process.execPath, [`--max-old-space-size=${mem}`, cli, 'project', 'one', P.file, doc, ...(flex ? [] : ['--no-flex'])], { cwd: HOME, stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1 << 28 }).toString();
        row = JSON.parse(s.slice(s.lastIndexOf('\n@@') + 3));
        state[doc] = { key, row };
      }
    } catch (e) {
      const err = String(e.stderr || e.message || e).split('\n').filter((l) => l.trim() && !/^\s+at /.test(l)).slice(-3).join(' | ').slice(0, 400);
      row = { doc, error: /heap out of memory|Allocation failed/i.test(String(e.stderr)) ? `out of memory at ${mem} MB (raise "memoryMb" in the project file, or lower the doc's detail)` : err };
      delete state[doc];
    }
    row.seconds = +((Date.now() - t) / 1000).toFixed(1);
    // install: only what passes (contract and minScore), unless forced; an existing game copy is kept beside it first
    if (install && P.install?.dir && !row.error) {
      const okScore = row.score >= (P.minScore ?? 0), okContract = !row.contract || row.contract.pass;
      if ((okScore && okContract) || force) {
        const dst = path.join(P.install.dir, `${doc}.glb`), bak = P.install.backup === false ? null : path.join(P.install.dir, `${doc}${P.install.backup || '.prev.glb.bak'}`);
        fs.mkdirSync(P.install.dir, { recursive: true });
        if (bak && fs.existsSync(dst)) fs.copyFileSync(dst, bak);
        fs.copyFileSync(path.join(P.outDir, `${doc}.glb`), dst);
        if (P.install.meta !== false) fs.copyFileSync(path.join(P.outDir, `${doc}.meta.json`), path.join(P.install.dir, `${doc}.meta.json`));
        row.installed = dst;
      } else row.installed = false, row.notInstalled = !okContract ? 'contract fails' : `score ${row.score} < ${P.minScore}`;
    }
    rows.push(row);
    log(rowLine(row));
    fs.writeFileSync(stateFile, JSON.stringify(state, null, 1));
  }
  const table = handover(P, rows);
  fs.writeFileSync(path.join(P.outDir, `${P.name}.handover.md`), table);
  fs.writeFileSync(path.join(P.outDir, `${P.name}.handover.json`), JSON.stringify(rows, null, 1));
  return { rows, table, seconds: +((Date.now() - t0) / 1000).toFixed(1), files: { md: path.join(P.outDir, `${P.name}.handover.md`), json: path.join(P.outDir, `${P.name}.handover.json`) } };
}

const rowLine = (r) => (r.error ? `${r.doc}: ERROR ${r.error}` : `${r.doc}: score ${r.score}, ${r.contract ? `contract ${r.contract.pass ? 'PASS' : 'FAIL'} ${r.contract.passed}/${r.contract.total}` : 'no contract'}, ${r.tris} tris, ${r.warnings.length} warnings${r.cached ? ', unchanged' : `, ${r.seconds} s, ${r.rssMb} MB`}${r.installed ? ', installed' : r.notInstalled ? `, NOT installed (${r.notInstalled})` : ''}`);

// The hand-over table agents used to write by hand: one row per doc, then the failing contract lines and warnings.
export function handover(P, rows) {
  const f = (x, n = 2) => (x == null ? '-' : Number(x).toFixed(n));
  const pt = (p) => (p ? `[${p.map((v) => f(v, 2)).join(', ')}]` : '-');
  const out = [`# ${P.name}: hand-over (${rows.length} docs, built ${new Date().toISOString().slice(0, 16).replace('T', ' ')})`, '',
    '| doc | score | contract | tris | bones | clips (s) | height | span bind / widest | lowest (worst clip) | footprint half x / z | muzzle | moves: m/loop, moveRate, skate | warnings |',
    '|---|---|---|---|---|---|---|---|---|---|---|---|---|'];
  for (const r of rows) {
    if (r.error) { out.push(`| ${r.doc} | ERROR | ${r.error.replace(/\|/g, '/')} | | | | | | | | | | |`); continue; }
    const low = r.clips.length ? r.clips.reduce((a, c) => (c.lowest < a.lowest ? c : a)) : null;
    out.push(`| ${r.doc} | ${r.score} | ${r.contract ? `${r.contract.pass ? 'PASS' : '**FAIL**'} ${r.contract.passed}/${r.contract.total}` : '-'} | ${r.tris} | ${r.bones} | ${r.clips.map((c) => `${c.name} ${c.seconds}${c.loop ? '' : ' once'}`).join(', ') || '-'} | ${f(r.size.top)} | ${f(r.size.span)} / ${f(Math.max(r.size.span, ...r.clips.map((c) => c.span)))} | ${low ? `${f(low.lowest, 3)} (${low.name})` : f(r.size.lowest, 3)} | ${f(r.footprint.halfX)} / ${f(r.footprint.halfZ)} | ${pt(r.points?.muzzle)} | ${r.moves.map((m) => `${m.clip}: ${m.metresPerLoop ?? '-'} m, ${m.moveRate ?? '-'} m/s${m.skateMm != null ? `, ${m.skateMm} mm` : ''}`).join('; ') || '-'} | ${r.warnings.length || ''} |`);
  }
  const fails = rows.filter((r) => r.contract && !r.contract.pass);
  if (fails.length) { out.push('', '## Contract failures', ''); for (const r of fails) for (const l of r.contract.fails) out.push(`- **${r.doc}**: ${l}`); }
  const warned = rows.filter((r) => r.warnings?.length);
  if (warned.length) { out.push('', '## Warnings', ''); for (const r of warned) for (const w of r.warnings) out.push(`- **${r.doc}**: ${w}`); }
  const inst = rows.filter((r) => r.installed);
  if (inst.length) out.push('', `Installed ${inst.length} of ${rows.length} into ${P.install.dir}.`);
  return out.join('\n') + '\n';
}
