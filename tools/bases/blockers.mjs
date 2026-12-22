// Which shipped bases would export_glb refuse as they stand? (export blocks on these codes at ANY severity)
//   node tools/bases/blockers.mjs [type,type]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Forge } from '../../core/forge.js';
import { EXPORT_BLOCKERS } from '../../mcp/lite.js';
const RF = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const want = (process.argv[2] || '').split(',').filter(Boolean);
const types = want.length ? want : fs.readdirSync(path.join(RF, 'bases')).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)).sort();
let bad = 0;
for (const t of types) {
  const b = JSON.parse(fs.readFileSync(path.join(RF, 'bases', `${t}.json`), 'utf8'));
  const r = await new Forge(`blk_${t}`, { ops: b.ops }).check({ flex: true });
  const clipOnlyLow = (p) => p.code === 'below-ground' && !/bind '/.test(String(p.msg || ''));
  const block = r.problems.filter((p) => p.severity === 'error' || (EXPORT_BLOCKERS.includes(p.code) && p.severity !== 'info' && !clipOnlyLow(p)));
  if (r.score < 80 || block.length) { bad++; console.log(`${t}: score ${r.score} ${block.map((p) => `[${p.severity} ${p.code}] ${String(p.msg).slice(0, 160)}`).join(' | ')}`); }
}
console.log(`${bad} of ${types.length} would be refused by export_glb`);
