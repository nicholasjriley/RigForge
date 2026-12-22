// Read an LM Studio conversation (~/.lmstudio/conversations/<id>.conversation.json) as a compact transcript of what a
// local model did with the rig-forge tools: its thinking (cut), each tool call with its arguments, the first lines of
// each reply, and its final words. node tools/lmstudio-transcript.mjs [file|latest] [--full]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = path.join(os.homedir(), '.lmstudio', 'conversations');
let file = process.argv[2] && process.argv[2] !== 'latest' ? process.argv[2] : null;
if (!file) file = fs.readdirSync(dir).filter((f) => f.endsWith('.conversation.json')).map((f) => path.join(dir, f)).sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0];
const full = process.argv.includes('--full');
const c = JSON.parse(fs.readFileSync(file, 'utf8'));
const cut = (s, n) => (s.length > n ? s.slice(0, n) + '...' : s);
console.log(`# ${c.name} (${c.lastUsedModel?.identifier || '?'}) ${file}`);
let calls = 0, errors = 0;
for (const m of c.messages) {
  const v = m.versions[m.currentlySelected ?? 0];
  if (v.role === 'user') { console.log(`\nUSER: ${cut(v.content.map((b) => b.text || '').join(' '), 600)}`); continue; }
  for (const s of v.steps || []) {
    if (s.type !== 'contentBlock') continue;
    for (const b of s.content || []) {
      if (b.type === 'text' && b.text?.trim()) console.log(s.style?.type === 'thinking' ? `  (thinks) ${cut(b.text.replace(/\s+/g, ' '), full ? 4000 : 220)}` : `\nSAYS: ${cut(b.text.trim(), full ? 8000 : 1500)}`);
      if (b.type === 'toolCallRequest') { calls++; console.log(`\n> ${b.name} ${cut(JSON.stringify(b.parameters ?? b.arguments ?? {}), full ? 4000 : 400)}`); }
      if (b.type === 'toolCallResult') {
        let t = b.content;
        try { const j = JSON.parse(t); t = Array.isArray(j) ? j.map((x) => x.text || `[${x.type}]`).join('\n') : t; } catch { /* plain */ }
        if (/^(ERROR|Error)|"isError"|^not exported/.test(t)) errors++;
        console.log(String(t).split('\n').slice(0, full ? 40 : 7).map((l) => `  < ${cut(l, full ? 1000 : 260)}`).join('\n'));
      }
    }
  }
}
console.log(`\n${calls} tool calls, ${errors} error replies`);
