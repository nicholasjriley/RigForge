// `rig-forge feedback`: ask the tester a few questions, then pack one zip to send back: their answers, a system
// summary, the AI's own notes (the feedback tool), which tools ran and which failed, and (if they agree) their models.
// Nothing is sent anywhere; paths are shown relative to the home folder.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline/promises';
import { createRequire } from 'node:module';
import { ROOT, HOME, MODELS, PORTABLE } from '../core/paths.js';
import { zipBuffers } from '../core/zip.js';

const QUESTIONS = [
  ['made', 'What did you try to make?'],
  ['ai', 'Which AI app and model did you use (for example Claude Desktop + Sonnet, LM Studio + qwen 9B)?'],
  ['good', 'What worked well?'],
  ['bad', 'What went wrong, or confused you or the AI?'],
  ['wish', 'What would you want it to do next?'],
  ['rating', 'Overall, from 1 (unusable) to 5 (great)?'],
];
const readJsonl = (f) => { try { return fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean); } catch { return []; } };
const tilde = (p) => (p.startsWith(os.homedir()) ? `~${p.slice(os.homedir().length)}` : p);

export async function feedback({ models: withModels = null, yes = false } = {}) {
  const tty = process.stdin.isTTY && !yes;
  const rl = tty ? readline.createInterface({ input: process.stdin, output: process.stdout }) : null;
  const answers = {};
  let includeModels = withModels ?? true;
  try {
    if (rl) {
      console.log('\nRig Forge feedback. Answer what you like; press Enter to skip a question.\n');
      for (const [k, q] of QUESTIONS) answers[k] = (await rl.question(`${q}\n> `)).trim();
      if (withModels == null) { const a = (await rl.question('\nInclude your models (the .rig.json files) so problems can be reproduced? [Y/n] ')).trim().toLowerCase(); includeModels = !a || a.startsWith('y'); }
    }
  } finally { rl?.close(); }

  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const notesFile = path.join(HOME, 'feedback', 'notes.jsonl'), logFile = path.join(HOME, 'logs', 'tools.jsonl');
  const notes = readJsonl(notesFile), calls = readJsonl(logFile);
  const { findChrome } = await import('../core/render.js');
  let sharp = 'no'; try { createRequire(import.meta.url)('sharp'); sharp = 'yes'; } catch {}
  const docs = (() => { try { return fs.readdirSync(MODELS).filter((f) => f.endsWith('.rig.json')); } catch { return []; } })();

  const L = [];
  L.push('# Rig Forge feedback', '', `- date: ${new Date().toISOString()}`, `- rig-forge: ${pkg.version}${PORTABLE ? ' (portable package)' : ''}`,
    `- system: ${process.platform} ${os.release()} ${process.arch}, ${os.cpus().length} CPUs, ${Math.round(os.totalmem() / 2 ** 30)} GB RAM`,
    `- node: ${process.versions.node}`, `- browser for renders: ${findChrome() ? tilde(findChrome()) : 'none'}`, `- sharp: ${sharp}`, `- work folder: ${tilde(HOME)}`, '');
  L.push('## Answers', '');
  for (const [k, q] of QUESTIONS) L.push(`**${q}**`, '', answers[k] || '_(skipped)_', '');
  L.push(`## Notes the AI left (feedback tool): ${notes.length}`, '');
  for (const n of notes) L.push(`- [${n.kind}] ${n.t.slice(0, 16)}${n.doc ? ` (${n.doc})` : ''} ${n.profile ? `[${n.profile}]` : ''}: ${n.note.replace(/\s+/g, ' ')}`);
  if (!notes.length) L.push('_(none)_');
  L.push('', `## Tool calls: ${calls.length}`, '');
  if (calls.length) {
    const by = {};
    for (const c of calls) { const b = (by[c.tool] ||= { n: 0, err: 0, ms: 0, max: 0 }); b.n++; if (!c.ok) b.err++; b.ms += c.ms || 0; b.max = Math.max(b.max, c.ms || 0); }
    L.push('| tool | calls | failed | avg ms | slowest ms |', '|---|---|---|---|---|');
    for (const [t, b] of Object.entries(by).sort((a, b) => b[1].n - a[1].n)) L.push(`| ${t} | ${b.n} | ${b.err} | ${Math.round(b.ms / b.n)} | ${b.max} |`);
    const errs = calls.filter((c) => !c.ok).slice(-40);
    L.push('', `### Last ${errs.length} failed calls`, '');
    for (const c of errs) L.push(`- ${c.t.slice(0, 16)} ${c.tool}${c.doc ? ` (${c.doc})` : ''}: ${String(c.error || '').replace(/\s+/g, ' ').slice(0, 300)}`);
  }
  L.push('', `## Models: ${docs.length}${includeModels ? ' (included)' : ' (not included)'}`, '');
  for (const f of docs) { try { const d = JSON.parse(fs.readFileSync(path.join(MODELS, f), 'utf8')); L.push(`- ${f.replace(/\.rig\.json$/, '')}: ${d.ops?.length ?? 0} ops`); } catch { L.push(`- ${f}: unreadable`); } }

  const entries = [{ name: 'report.md', data: L.join('\n') + '\n' }];
  if (fs.existsSync(notesFile)) entries.push({ name: 'notes.jsonl', data: fs.readFileSync(notesFile) });
  if (fs.existsSync(logFile)) entries.push({ name: 'tools.jsonl', data: fs.readFileSync(logFile) });
  if (includeModels) for (const f of docs) entries.push({ name: `models/${f}`, data: fs.readFileSync(path.join(MODELS, f)) });
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 13);
  const out = path.join(HOME, `RigForge-feedback-${stamp}.zip`);
  fs.mkdirSync(HOME, { recursive: true });
  fs.writeFileSync(out, zipBuffers(entries));

  // start the next report fresh: move what was just packed aside
  const sent = path.join(HOME, 'feedback', 'sent');
  fs.mkdirSync(sent, { recursive: true });
  for (const f of [notesFile, logFile]) if (fs.existsSync(f)) fs.renameSync(f, path.join(sent, `${stamp}-${path.basename(f)}`));

  console.log(`\nSaved ${out}\n(${notes.length} AI notes, ${calls.length} tool calls${includeModels ? `, ${docs.length} models` : ''}). Send this file to whoever gave you Rig Forge. Thank you!`);
  return out;
}
