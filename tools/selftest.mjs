// Self-test runs: a fresh AI builds a brief with the MCP tools, this script measures what happened from the call log
// and a real check, Rig Forge gets fixed, and the same brief is built again. The steps are in docs/SELFTEST.md.
//   node tools/selftest.mjs preflight                        is it safe to start
//   node tools/selftest.mjs new <doc> --brief <file> [--idea "..."]
//   node tools/selftest.mjs begin <run> [--doc <name>]       right before a builder starts
//   node tools/selftest.mjs end <run>                        right after it ends: measure the round
//   node tools/selftest.mjs backup <run> <file...>           copy code files before editing them
//   node tools/selftest.mjs compare <run>                    round by round
//   node tools/selftest.mjs close <run> [--no-retest "why"]  validate issues.json and add the run to the ledger
//                                       [--amend]             replace a closed run's entry (faults fixed since)
//   node tools/selftest.mjs history                          what keeps coming back
// Records live in <RF_HOME>/selftest (not in git): runs/<id>/{brief.md, run.json, round-N.json, issues.json, before/}
// and ledger.jsonl.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { ROOT, HOME, MODELS, LOGS } from '../core/paths.js';
import { readLearned, validateLearned, SHOWN } from '../mcp/learned.js';

const DIR = path.join(HOME, 'selftest'), RUNS = path.join(DIR, 'runs'), LEDGER = path.join(DIR, 'ledger.jsonl');
export const KINDS = ['tool-bug', 'silent', 'missing', 'guidance', 'brief', 'builder'];
export const STATUSES = ['fixed', 'open', 'wontfix'];
const NEEDS_TEST = ['tool-bug', 'silent', 'missing']; // a change in behaviour; guidance is words, a brief fault is the skill's

const readJson = (f, d = null) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { if (e.code === 'ENOENT') return d; throw new Error(`${f}: ${e.message}`); } };
const writeJson = (f, o) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(o, null, 1) + '\n'); };
const readLines = (f) => { const out = []; for (const x of [f + '.1', f]) { try { for (const l of fs.readFileSync(x, 'utf8').split('\n')) if (l.trim()) { try { out.push(JSON.parse(l)); } catch {} } } catch {} } return out; };
const count = (list, key) => list.reduce((m, x) => (m.set(key(x), (m.get(key(x)) || 0) + 1), m), new Map());

// ---------- measuring ----------
// records of one round: in the time window, about this doc (or about no doc: guide, info)
export const inRound = (rec, doc, t0, t1) => rec.t >= t0 && rec.t <= t1 && (!rec.doc || rec.doc === doc || rec.doc.startsWith(doc + '_'));

export function logMetrics(records, doc, t0, t1) {
  const calls = records.filter((r) => inRound(r, doc, t0, t1) && r.tool);
  const byTool = {};
  for (const c of calls) { const b = (byTool[c.tool] ||= { n: 0, errors: 0, ms: 0 }); b.n++; b.ms += c.ms || 0; if (!c.ok) b.errors++; }
  const errors = [...count(calls.filter((c) => !c.ok), (c) => `${c.tool}: ${String(c.error || '').slice(0, 240)}`)]
    .map(([error, n]) => ({ n, error })).sort((a, b) => b.n - a.n);
  const others = [...new Set(records.filter((r) => r.t >= t0 && r.t <= t1 && r.doc && !inRound(r, doc, t0, t1)).map((r) => r.doc))];
  return { calls: calls.length, errorCalls: calls.filter((c) => !c.ok).length, undos: byTool.undo?.n || 0, toolSec: Math.round(calls.reduce((s, c) => s + (c.ms || 0), 0) / 100) / 10, byTool, errors, otherDocs: others };
}

// build + check + export in a child process (regress.mjs one), under the machine's build lock
export function measureDoc(doc) {
  const file = path.join(MODELS, `${doc}.rig.json`);
  const data = readJson(file);
  if (!data) return { exists: false };
  const ops = Object.fromEntries([...count(data.ops || [], (o) => o.op)].sort((a, b) => b[1] - a[1]));
  const out = { exists: true, ops: (data.ops || []).length, opKinds: ops };
  try {
    const s = execFileSync(process.execPath, [path.join(ROOT, 'tools', 'lock-run.mjs'), process.execPath, '--max-old-space-size=3072', path.join(ROOT, 'tools', 'regress.mjs'), 'one', file],
      { maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'pipe'] }).toString();
    const m = JSON.parse(s.slice(s.lastIndexOf('\n@@') + 3));
    const { parts, name, ...rest } = m;
    Object.assign(out, rest);
  } catch (e) { out.error = String(e.stderr || e.message).split('\n').filter(Boolean).slice(-4).join(' | ').slice(0, 600); }
  return out;
}

// ---------- runs ----------
function findRun(q) {
  if (!q) throw new Error('which run? (node tools/selftest.mjs history lists them)');
  const all = fs.existsSync(RUNS) ? fs.readdirSync(RUNS) : [];
  const hit = all.includes(q) ? [q] : all.filter((r) => r.includes(q));
  if (hit.length !== 1) throw new Error(hit.length ? `'${q}' matches ${hit.join(', ')}` : `no run '${q}'`);
  const dir = path.join(RUNS, hit[0]);
  return { id: hit[0], dir, run: readJson(path.join(dir, 'run.json')) };
}
const save = (r) => writeJson(path.join(r.dir, 'run.json'), r.run);
const opt = (args, name) => { const i = args.indexOf(name); if (i < 0) return undefined; const v = args[i + 1]; args.splice(i, 2); return v; };

function preflight() {
  const notes = [];
  const free = Math.round(os.freemem() / 1e6);
  if (free < 1500) notes.push(`only ${free} MB of memory free: a build may fail`);
  if (fs.existsSync(path.join(ROOT, 'out', '.heavy.lock'))) notes.push('the build lock is held: another session is building');
  const last = readLines(path.join(LOGS, 'tools.jsonl')).at(-1);
  if (last && Date.now() - Date.parse(last.t) < 3 * 60e3) notes.push(`rig-forge was called ${Math.round((Date.now() - Date.parse(last.t)) / 1000)} s ago (${last.tool} ${last.doc || ''}): another AI may be using it, which pollutes the call counts`);
  let dirty = [];
  try { dirty = execFileSync('git', ['status', '--porcelain', '--', 'core', 'mcp', 'kit', 'tools', 'docs', 'README.md', 'web', 'server.js'], { cwd: ROOT, stdio: ['ignore', 'pipe', 'ignore'] }).toString().split('\n').filter(Boolean); } catch {}
  const open = (fs.existsSync(RUNS) ? fs.readdirSync(RUNS) : []).filter((id) => !readJson(path.join(RUNS, id, 'run.json'))?.closed);
  console.log(`free memory ${free} MB`);
  console.log(dirty.length ? `uncommitted code (may be another session's: edit, never revert or stash):\n  ${dirty.join('\n  ')}` : 'code is clean');
  if (open.length) console.log(`open runs: ${open.join(', ')}`);
  console.log(notes.length ? `WAIT:\n- ${notes.join('\n- ')}` : 'ok to start');
}

function newRun(args) {
  const brief = opt(args, '--brief'), idea = opt(args, '--idea'), doc = args[0];
  if (!doc || !/^[\w.-]+$/.test(doc)) throw new Error('new <doc> --brief <file>: doc name is letters, digits, _ . -');
  if (!brief || !fs.existsSync(brief)) throw new Error('new: --brief <file> (the saved brief) is required');
  const stamp = new Date().toISOString().slice(0, 16).replace(/[-:]/g, '').replace('T', '-');
  const id = `${stamp}-${doc}`, dir = path.join(RUNS, id);
  if (fs.existsSync(dir)) throw new Error(`run ${id} already exists`);
  fs.mkdirSync(dir, { recursive: true });
  fs.copyFileSync(brief, path.join(dir, 'brief.md')); // frozen: every round builds the same words
  writeJson(path.join(dir, 'run.json'), { id, doc, idea: idea || '', created: new Date().toISOString(), rounds: [] });
  writeJson(path.join(dir, 'issues.json'), []);
  console.log(`run ${id}\n${dir}`);
}

function begin(args) {
  const name = opt(args, '--doc'), r = findRun(args[0]);
  if (r.run.rounds.some((x) => !x.t1)) throw new Error('a round is still open: end it first');
  const n = r.run.rounds.length + 1, doc = name || (n === 1 ? r.run.doc : `${r.run.doc}_r${n}`);
  if (fs.existsSync(path.join(MODELS, `${doc}.rig.json`))) throw new Error(`model '${doc}' already exists: a builder would continue it. Give --doc <new name>.`);
  r.run.rounds.push({ n, doc, t0: new Date().toISOString() });
  save(r);
  console.log(`round ${n}: doc '${doc}', brief ${path.join(r.dir, 'brief.md')}`);
}

function end(args) {
  const r = findRun(args[0]), round = r.run.rounds.at(-1);
  if (!round || round.t1) throw new Error('no open round: begin one first');
  const t1 = new Date().toISOString();
  const log = logMetrics(readLines(path.join(LOGS, 'tools.jsonl')), round.doc, round.t0, t1);
  const notes = readLines(path.join(HOME, 'feedback', 'notes.jsonl')).filter((x) => inRound(x, round.doc, round.t0, t1)).map(({ kind, note, doc }) => ({ kind, note, ...(doc ? { doc } : {}) }));
  let newBases = [];
  try { const b = path.join(MODELS, 'bases'); newBases = fs.readdirSync(b).filter((f) => f.endsWith('.json') && fs.statSync(path.join(b, f)).mtime.toISOString() >= round.t0); } catch {}
  const model = measureDoc(round.doc);
  const metrics = { n: round.n, doc: round.doc, t0: round.t0, t1, wallMin: Math.round((Date.parse(t1) - Date.parse(round.t0)) / 6000) / 10, log, model, notes };
  writeJson(path.join(r.dir, `round-${round.n}.json`), metrics);
  round.t1 = t1;
  save(r);
  print(metrics);
  if (!log.calls) console.log('WARNING: no rig-forge calls were logged in this round: nothing was tested');
  if (log.otherDocs.length) console.log(`WARNING: other docs were worked on in this window (${log.otherDocs.join(', ')}): calls without a doc name may not be this builder's`);
  if (newBases.length) console.log(`WARNING: bases saved during the round (${newBases.join(', ')}) would help a later round: move them out of models/bases before a re-test`);
}

const warns = (m) => (m.model.problems || []).filter((p) => p.s !== 'info');
function print(m) {
  const d = m.model, l = m.log;
  console.log(`round ${m.n} '${m.doc}': ${m.wallMin} min, ${l.calls} tool calls (${l.errorCalls} errors, ${l.undos} undos), ${l.toolSec} s in tools`);
  console.log(!d.exists ? 'model: NOT MADE' : d.error ? `model: DOES NOT BUILD: ${d.error}` : `model: score ${d.score}, ${d.tris} tris, ${d.bones} bones, ${d.clips} clips, ${d.ops} ops, built in ${d.build_ms} ms${d.contract?.length ? `, contract FAILS: ${d.contract.join(', ')}` : ''}`);
  for (const p of warns(m)) console.log(`  ${p.s} ${p.code}: ${p.msg.slice(0, 200)}`);
  if (l.errors.length) console.log('errors:\n' + l.errors.slice(0, 12).map((e) => `  ${e.n}x ${e.error}`).join('\n'));
  if (m.notes.length) console.log('builder notes:\n' + m.notes.map((x) => `  [${x.kind}] ${x.note.slice(0, 400)}`).join('\n'));
}

export function compareRounds(rounds) {
  const rows = [['score', (m) => m.model.score ?? '-'], ['tool calls', (m) => m.log.calls], ['error calls', (m) => m.log.errorCalls], ['undos', (m) => m.log.undos],
    ['tool seconds', (m) => m.log.toolSec], ['minutes', (m) => m.wallMin], ['triangles', (m) => m.model.tris ?? '-'],
    ['warnings', (m) => (m.model.exists ? warns(m).length : '-')], ['contract fails', (m) => m.model.contract?.length ?? 0], ['builder notes', (m) => m.notes.length]];
  const lines = [`| | ${rounds.map((m) => `round ${m.n}`).join(' | ')} |`, `|---|${rounds.map(() => '---').join('|')}|`,
    ...rows.map(([k, f]) => `| ${k} | ${rounds.map(f).join(' | ')} |`)];
  const a = rounds[0], b = rounds.at(-1);
  if (rounds.length > 1) {
    const codes = (m) => new Set(warns(m).map((p) => p.code)), ca = codes(a), cb = codes(b);
    const errs = (m) => new Set(m.log.errors.map((e) => e.error.slice(0, 80))), ea = errs(a), eb = errs(b);
    const minus = (x, y) => [...x].filter((v) => !y.has(v));
    lines.push('', `warnings gone: ${minus(ca, cb).join(', ') || 'none'}; new: ${minus(cb, ca).join(', ') || 'none'}`);
    lines.push(`errors gone: ${minus(ea, eb).length}; new: ${minus(eb, ea).length}${minus(eb, ea).length ? ` (${minus(eb, ea).join(' || ')})` : ''}`);
    lines.push('One build each side: a difference can be luck. The regression tests are the proof a fix works.');
  }
  return lines.join('\n');
}

const roundsOf = (r) => r.run.rounds.filter((x) => x.t1).map((x) => readJson(path.join(r.dir, `round-${x.n}.json`)));

function backup(args) {
  const r = findRun(args[0]);
  for (const f of args.slice(1)) {
    const abs = path.resolve(ROOT, f), rel = path.relative(ROOT, abs);
    if (rel.startsWith('..')) throw new Error(`${f} is outside rig-forge`);
    const to = path.join(r.dir, 'before', rel);
    if (fs.existsSync(to)) { console.log(`${rel}: already saved (kept the first copy)`); continue; }
    fs.mkdirSync(path.dirname(to), { recursive: true });
    if (fs.existsSync(abs)) { fs.copyFileSync(abs, to); console.log(`saved ${rel}`); } else console.log(`${rel}: new file, nothing to save`);
  }
}

// -> what stops this run from being called done
export function validateIssues(issues, { id, rounds, noRetest, testSource, learned }) {
  if (!Array.isArray(issues)) return ['issues.json must be an array'];
  const bad = [];
  let fixedTool = false;
  issues.forEach((x, i) => {
    const at = `issue ${i + 1}${x?.title ? ` (${x.title})` : ''}`;
    for (const k of ['title', 'cause', 'evidence']) if (!x?.[k]) bad.push(`${at}: ${k} missing`);
    if (!KINDS.includes(x?.kind)) bad.push(`${at}: kind must be one of ${KINDS.join(', ')}`);
    if (!STATUSES.includes(x?.status)) bad.push(`${at}: status must be one of ${STATUSES.join(', ')}`);
    if (x?.status !== 'fixed') return;
    if (x.kind === 'builder') bad.push(`${at}: a builder slip is not fixed; if the tool now catches it, its kind is silent or missing`);
    if (!x.fix) bad.push(`${at}: fix missing (what changed)`);
    if (!x.swept) bad.push(`${at}: swept missing (the text rewritten for this change, or what was searched and found nothing to change)`);
    if (x.kind !== 'brief' && !x.surfaced) bad.push(`${at}: surfaced missing (where a builder AI hears of it: check code, error text, op docs, guide, learned)`);
    if (NEEDS_TEST.includes(x.kind)) {
      fixedTool = true;
      if (!x.test) bad.push(`${at}: test missing (the tools/test.mjs section that fails without the fix)`);
      else if (!testSource.includes(`section('${x.test}'`)) bad.push(`${at}: no section('${x.test}') in tools/test.mjs`);
    }
    if (/\blearned\b/.test(x.surfaced || '') && !learned.some((e) => e.run === id)) bad.push(`${at}: surfaced says learned, but mcp/learned.json has no entry with run '${id}'`);
  });
  bad.push(...validateLearned(learned));
  if (!rounds.length) bad.push('no finished round');
  if (fixedTool && rounds.length < 2 && !noRetest) bad.push('fixes were made but the brief was not built again: run a second round, or give --no-retest "why"');
  return bad;
}

function close(args) {
  const noRetest = opt(args, '--no-retest'), amend = args.includes('--amend'), r = findRun(args.find((x) => x !== '--amend'));
  if (r.run.closed && !amend) throw new Error('this run is already closed (--amend records faults fixed since)');
  if (r.run.rounds.some((x) => !x.t1)) throw new Error('a round is still open: end it first');
  const issues = readJson(path.join(r.dir, 'issues.json'), []), rounds = roundsOf(r), learned = readLearned();
  const bad = validateIssues(issues, { id: r.id, rounds, noRetest, testSource: fs.readFileSync(path.join(ROOT, 'tools', 'test.mjs'), 'utf8'), learned });
  if (bad.length) { console.log(`NOT DONE:\n- ${bad.join('\n- ')}`); process.exitCode = 1; return; }
  const entry = { t: new Date().toISOString(), run: r.id, idea: r.run.idea, ...(noRetest ? { noRetest } : {}),
    rounds: rounds.map((m) => ({ doc: m.doc, score: m.model.score ?? null, calls: m.log.calls, errors: m.log.errorCalls, toolSec: m.log.toolSec, warnings: m.model.exists ? warns(m).map((p) => p.code) : [] })),
    issues: issues.map(({ cause, kind, status, title }) => ({ cause, kind, status, title })) };
  fs.writeFileSync(LEDGER, [...readLines(LEDGER).filter((e) => e.run !== r.id), entry].map((e) => JSON.stringify(e) + '\n').join(''));
  r.run.closed = entry.t;
  save(r);
  console.log(`closed ${r.id}: ${issues.filter((x) => x.status === 'fixed').length} fixed, ${issues.filter((x) => x.status === 'open').length} open`);
  console.log(compareRounds(rounds));
  const full = learned.filter((e) => (e.profile || 'full') !== 'lite').length;
  if (full > SHOWN.full) console.log(`mcp/learned.json has ${full} lessons; the guide shows ${SHOWN.full}. Move the oldest into the guide or op docs and delete them.`);
}

export function summarize(ledger) {
  const by = new Map();
  for (const e of ledger) for (const x of e.issues) {
    const c = by.get(x.cause) || by.set(x.cause, { cause: x.cause, seen: 0, fixedOnce: false, cameBack: false, last: '', title: '' }).get(x.cause);
    c.seen++;
    if (c.fixedOnce) c.cameBack = true;
    if (x.status === 'fixed') c.fixedOnce = true;
    c.last = x.status; c.title = x.title;
  }
  return [...by.values()].sort((a, b) => Number(b.cameBack) - Number(a.cameBack) || b.seen - a.seen);
}

function history() {
  const ledger = readLines(LEDGER);
  if (!ledger.length) return console.log('no closed runs yet');
  for (const e of ledger) console.log(`${e.run}  score ${e.rounds.map((x) => x.score).join(' -> ')}  errors ${e.rounds.map((x) => x.errors).join(' -> ')}  ${e.idea}`);
  console.log('\ncauses (came back after a fix first):');
  for (const c of summarize(ledger)) console.log(`  ${c.cameBack ? 'CAME BACK ' : ''}${c.cause}: seen ${c.seen}, ${c.last} - ${c.title}`);
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) {
  const [cmd, ...args] = process.argv.slice(2);
  const run = { preflight, new: newRun, begin, end, backup, close, history, compare: (a) => console.log(compareRounds(roundsOf(findRun(a[0])))) }[cmd];
  if (!run) { console.log(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\nimport ')[0]); process.exit(cmd ? 1 : 0); }
  try { run(args); } catch (e) { console.log(`selftest ${cmd}: ${e.message}`); process.exit(1); }
}
