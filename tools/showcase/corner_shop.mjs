// Showcase: a corner shop walk-up from the facade grammar, cut into chunk bones, with baked destruction clips.
// node tools/showcase/corner_shop.mjs [name] -> examples/<name>.rig.json
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const EXAMPLES = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../examples');
const ops = [
  { op: 'add_building', name: 'shop', style: 'brick', footprint: [12, 9], floors: 4, seed: 7, signs: 0.8, awnings: 0.8,
    balconies: 0.3, fireEscape: 1, roofItems: 0.7, lit: 0.25, fronts: ['z', 'x'], maxChunks: 16 },
  { op: 'destruction_clip', name: 'explode', mode: 'explode', origin: [3, 2, 5], strength: 0.6, seed: 2 },
  { op: 'destruction_clip', name: 'topple', mode: 'topple', dir: [1, 0], seed: 3 },
  { op: 'destruction_clip', name: 'pancake', mode: 'pancake', seed: 4 },
  { op: 'add_lods', levels: ['proxy'] },
];
const name = process.argv[2] || 'corner_shop';
fs.writeFileSync(path.join(EXAMPLES, `${name}.rig.json`), JSON.stringify({ format: 'rig-forge/1', name, ops }, null, 1) + '\n');
console.log('wrote', name, ops.length, 'ops');
