// Short lessons from self-test runs (tools/selftest.mjs, docs/SELFTEST.md): what an AI using Rig Forge should know
// and would not guess. The MCP server names the newest ones when a session starts, guide shows them in its overview,
// and guide {ops:[...]} shows the ones about those ops. The data is mcp/learned.json, oldest first:
//   { date: 'YYYY-MM-DD', run: '<self-test run id>', title: '<a few words>', text: '<what to do, one or two lines>',
//     ops: ['add_solid'], profile: 'full' | 'lite' | 'both' }      (ops and profile optional; profile default 'full')
// Read at call time, so a new entry needs no restart (the startup line is read once per session).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'learned.json');
// how many the overview shows; an older lesson belongs in the permanent guide or op docs by then
export const SHOWN = { full: 12, lite: 3 };
export const LIMITS = { title: 60, text: 220 };
const HEADLINES = 3;

export function readLearned(file = FILE) {
  try { const a = JSON.parse(fs.readFileSync(file, 'utf8')); return Array.isArray(a) ? a : []; } catch { return []; }
}

// newest first, for one profile
export function forProfile(profile = 'full', entries = readLearned()) {
  return entries.filter((e) => e && e.text && ((e.profile || 'full') === profile || e.profile === 'both')).reverse();
}

export function learnedBlock(profile = 'full', entries) {
  const l = forProfile(profile, entries).slice(0, SHOWN[profile] || SHOWN.full);
  return l.length ? `LEARNED FROM TEST RUNS (newest first)\n${l.map((e) => `- ${e.text}`).join('\n')}` : '';
}

export function learnedForOps(names, profile = 'full', entries) {
  return forProfile(profile, entries).filter((e) => (e.ops || []).some((o) => names.includes(o))).map((e) => e.text);
}

// appended to the MCP initialize instructions: what every session sees without asking
export function learnedHeadline(profile = 'full', entries) {
  const l = forProfile(profile, entries).slice(0, HEADLINES);
  return l.length ? ` Newest lessons from test runs: ${l.map((e) => e.title).join('; ')} (guide {} explains them).` : '';
}

// -> problems with the data, for the tests and for selftest close
export function validateLearned(entries) {
  if (!Array.isArray(entries)) return ['learned.json must be an array'];
  const bad = [];
  entries.forEach((e, i) => {
    for (const k of ['date', 'run', 'title', 'text']) if (!e?.[k] || typeof e[k] !== 'string') bad.push(`entry ${i}: ${k} missing`);
    for (const [k, n] of Object.entries(LIMITS)) if (typeof e?.[k] === 'string' && e[k].length > n) bad.push(`entry ${i}: ${k} is ${e[k].length} chars (max ${n})`);
    if (e?.profile && !['full', 'lite', 'both'].includes(e.profile)) bad.push(`entry ${i}: profile must be full, lite or both`);
    if (e?.ops && !Array.isArray(e.ops)) bad.push(`entry ${i}: ops must be an array`);
  });
  return bad;
}
