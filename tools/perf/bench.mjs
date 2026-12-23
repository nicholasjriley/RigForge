// How much faster is one copy of Rig Forge than another?
//   node tools/perf/bench.mjs <before folder> <after folder> <doc,doc:bake,...> [runs=5]
// Each run is its own process, one at a time, before and after taking turns, so slow drift of the machine hits both.
// Prints the median CPU seconds (steadier on a busy machine) and clock seconds per stage, and checks the GLBs match.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..'), A = process.argv.slice(2);
if (A[0] === 'one') {
  process.env.RF_NOMESHCACHE = '1';
  const { Forge } = await import(pathToFileURL(path.join(path.resolve(A[1]), 'core/forge.js')).href), [name, bake] = A[2].split(':');
  const file = [`examples/${name}.rig.json`, `bases/${name}.json`].map((f) => path.join(HERE, f)).find((f) => fs.existsSync(f)), doc = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (bake) doc.ops.push({ op: 'settings', textures: 'bake', textureSize: 1024 });
  const fg = new Forge('perf', doc), T = [], mark = () => { const c = process.cpuUsage(); T.push([performance.now(), (c.user + c.system) / 1000]); };
  mark(); await fg.build(); mark(); await fg.check({ flex: true }); mark(); const glb = await fg.glb(); mark();
  const d = (i, j, k) => T[j][k] - T[i][k];
  console.log('@@' + JSON.stringify({ build: d(0, 1, 1), check: d(1, 2, 1), glb: d(2, 3, 1), cpu: d(0, 3, 1), clock: d(0, 3, 0), hash: createHash('sha1').update(glb).digest('hex') }));
  process.exit(0);
}
const [before, after, docs, runs = '5'] = A, med = (v) => v.sort((x, y) => x - y)[v.length >> 1], s = (ms) => (ms / 1000).toFixed(2).padStart(6);
const one = (root, doc) => JSON.parse(execFileSync(process.execPath, [fileURLToPath(import.meta.url), 'one', root, doc], { maxBuffer: 1 << 26, stdio: ['ignore', 'pipe', 'inherit'] }).toString().split('@@').pop());
for (const doc of docs.split(',')) {
  const R = [[], []];
  for (let i = 0; i < +runs; i++) for (const k of i % 2 ? [1, 0] : [0, 1]) R[k].push(one(k ? after : before, doc));
  const m = (k, f) => med(R[k].map((r) => r[f])), same = new Set(R.flat().map((r) => r.hash)).size === 1;
  console.log(`${doc.padEnd(16)} ${same ? 'same GLB' : 'GLB DIFFERS'} | ` + ['cpu', 'clock', 'build', 'check', 'glb'].map((f) => `${f} ${s(m(0, f))} -> ${s(m(1, f))} (${(100 * (m(1, f) / m(0, f) - 1)).toFixed(0)}%)`).join(' | '));
}
