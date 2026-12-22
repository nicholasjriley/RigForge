// The showcase examples that start from something the tool ships: a person in one op, and four of the finished bases.
//   node tools/showcase/finished.mjs        writes examples/<name>.rig.json
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

process.chdir(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..'));
const save = (name, ops) => fs.writeFileSync(`examples/${name}.rig.json`, JSON.stringify({ format: 'rig-forge/1', name, ops }, null, 1) + '\n');

// one op makes the person; he waves in his idle clip, and talk is a clip of its own
save('fisherman', [
  { op: 'add_person', style: 'stylised', age: 62, sex: 'male', weight: 0.3, skin: 0.3, beard: 'beard', beardColor: 'grey', hairColor: 'grey',
    top: 'sweater', topColor: '#2f4a63', over: 'coat', overColor: '#e8b923', bottom: 'trousers', bottomColor: '#3b4048',
    shoes: 'boots', hat: 'beanie', hatColor: '#a63a2b', expression: { smile: 0.5 }, seed: 12 },
  { op: 'gesture', kind: 'wave', into: 'idle' },
  { op: 'gesture', kind: 'talk' },
]);
for (const [name, base] of [['kitten', 'kitten'], ['trex', 'trex'], ['eagle', 'eagle'], ['battle_tank', 'battle_tank']])
  save(name, JSON.parse(fs.readFileSync(`bases/${base}.json`, 'utf8')).ops);
