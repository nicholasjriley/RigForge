// Seeded-fault test for the mechanical audit: each mutation of a saved unit (in memory, the model file is not touched)
// must be caught by check with the expected code, and the unmutated unit must be clean of it.
//   node scifi/seeded-faults.mjs [doc] [label filter]   (default scifi_tank; fast check, about 17 s per case)
import fs from 'node:fs';
import { Forge } from '../core/forge.js';

const docName = process.argv[2] || 'scifi_tank';
const base = JSON.parse(fs.readFileSync(new URL(`../models/${docName}.rig.json`, import.meta.url), 'utf8'));
const bonesOf = (ops) => new Set(ops.filter((o) => o.op === 'add_bone').map((o) => o.name));

const CASES = {
  scifi_tank: [
    ['clean', null, (ops) => ops],
    ['a linkage removed (skirt hangers)', 'floating', (ops) => ops.filter((o) => !(o.op === 'add_solid' && /^skirt_hanger_/.test(o.name)))],
    ['a pin buried in the hull without a declaration', 'overlap', (ops) => [...ops.slice(0, -1), { op: 'add_solid', name: 'seed_pin', kind: 'cylinder', from: [1.0, 0.75, 1.2], to: [1.2, 0.75, 1.2], radius: 0.05, bone: 'arm_3.L' }, ops.at(-1)]],
    ['split ends 3 deg off where aa_track starts', 'clip-seam', (ops) => ops.map((o) => {
      if (o.op !== 'add_clip' || o.name !== 'split') return o;
      const k = o.keys.cradle.map((x) => [...x]); k[k.length - 1][1] += 3;
      return { ...o, keys: { ...o.keys, cradle: k } };
    })],
    // (the heave joint is limited to 8 cm, so the dip goes on the root)
    ['the whole tank dips 0.6 m in fire_main', 'below-ground', (ops) => ops.map((o) => (o.op === 'add_clip' && o.name === 'fire_main' ? { ...o, root: [[0, [0, 0, 0]], [0.3, [0, -0.6, 0]], [o.duration, [0, 0, 0]]] } : o))],
  ],
};

const cases = CASES[docName];
if (!cases) { console.log(`no cases for ${docName}`); process.exit(2); }
let bad = 0;
const only = process.argv[3]; // optional: run only the cases whose label contains this
for (const [label, code, mutate] of cases) {
  if (only && !label.includes(only)) continue;
  const ops = mutate(base.ops);
  const t = Date.now();
  const rep = await new Forge(`${docName}_seed`, { ...base, ops }).check({ flex: true, fast: true });
  const audit = new Set(['floating', 'overlap', 'clip-seam', 'contact', 'below-ground']);
  const found = rep.problems.filter((p) => audit.has(p.code));
  const pass = code ? found.some((p) => p.code === code) : found.length === 0;
  if (!pass) bad++;
  const hit = code ? found.find((p) => p.code === code) : null;
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${label}: ${code ? (hit ? `caught as ${code}: ${hit.msg.slice(0, 220)}` : `NOT caught (found: ${found.map((p) => p.code).join(', ') || 'nothing'})`) : (found.length ? `not clean: ${found.map((p) => p.code + ': ' + p.msg.slice(0, 160)).join(' | ')}` : 'clean')} (${Date.now() - t} ms)`);
}
console.log(bad ? `${bad} FAILED` : 'all seeded faults caught, clean unit silent');
process.exitCode = bad ? 1 : 0;
void bonesOf;
