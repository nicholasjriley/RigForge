// Do two copies of Rig Forge build the same models, byte for byte?
//   node tools/perf/hashes.mjs run <rig-forge folder> <out.jsonl> [--shard=1/2] [--bake] [--nocheck] [--only=a,b] [--skip=a,b]
//   node tools/perf/hashes.mjs compare <before.jsonl,...> <after.jsonl,...>
// run: score, problems and the SHA-1 of the exported GLB for every doc in this checkout's examples/ and bases/ (the same
// docs whichever folder's core/ builds them). --bake: with baked textures. --nocheck: the GLB only (faster). Appends, and skips what is in the file.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';

const [cmd, a, b] = process.argv.slice(2), opt = (n) => process.argv.find((x) => x.startsWith(`--${n}=`))?.slice(n.length + 3);
const HERE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const rows = (list) => new Map(list.split(',').filter((f) => fs.existsSync(f)).flatMap((f) => fs.readFileSync(f, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l))).map((r) => [r.key, r]));
if (cmd === 'run') {
  process.env.RF_NOMESHCACHE = '1';
  const { Forge } = await import(pathToFileURL(path.join(path.resolve(a), 'core/forge.js')).href);
  const [i, n] = (opt('shard') || '1/1').split('/').map(Number), only = opt('only')?.split(','), skip = opt('skip')?.split(',') || [], bake = process.argv.includes('--bake'), nocheck = process.argv.includes('--nocheck'), done = rows(b);
  const files = [...fs.readdirSync(path.join(HERE, 'examples')).filter((f) => f.endsWith('.rig.json')).map((f) => 'examples/' + f), ...fs.readdirSync(path.join(HERE, 'bases')).filter((f) => f.endsWith('.json')).map((f) => 'bases/' + f)]
    .filter((f, k) => (only ? only.includes(path.basename(f).split('.')[0]) : k % n === i - 1 && !skip.includes(path.basename(f).split('.')[0])));
  for (const f of files) {
    const key = f + (bake ? ' bake' : '');
    if (done.has(key)) continue;
    const doc = JSON.parse(fs.readFileSync(path.join(HERE, f), 'utf8')), row = { key };
    try {
      if (bake) doc.ops.push({ op: 'settings', textures: 'bake', textureSize: 512 });
      const fg = new Forge('perf', doc), t = performance.now();
      const rep = nocheck ? { problems: [] } : await fg.check({ flex: true }), glb = await fg.glb();
      Object.assign(row, { ms: Math.round(performance.now() - t), score: rep.score, problems: createHash('sha1').update(JSON.stringify(rep.problems)).digest('hex').slice(0, 12), bytes: glb.byteLength, glb: createHash('sha1').update(glb).digest('hex') });
    } catch (e) { row.error = e.message.slice(0, 200); }
    fs.appendFileSync(b, JSON.stringify(row) + '\n');
  }
} else if (cmd === 'compare') {
  const A = rows(a), B = rows(b); let same = 0, bad = 0, err = 0, ta = 0, tb = 0;
  for (const [k, x] of A) {
    const y = B.get(k);
    if (!y) { bad++; console.log(`${k}: missing after`); continue; }
    if (x.error || y.error) { if (x.error !== y.error) bad++; else err++; console.log(`${k}: error before: ${x.error || 'none'} | after: ${y.error || 'none'}`); continue; }
    ta += x.ms; tb += y.ms;
    const d = ['score', 'problems', 'bytes', 'glb'].filter((f) => x[f] !== y[f]);
    if (d.length) { bad++; console.log(`${k}: DIFFERENT ${d.map((f) => `${f} ${x[f]} -> ${y[f]}`).join(', ')}`); } else same++;
  }
  console.log(`${same} identical, ${bad} different, ${err} failed the same way (of ${A.size}); ${(ta / 1000).toFixed(1)} s -> ${(tb / 1000).toFixed(1)} s`);
  process.exit(bad ? 1 : 0);
} else { console.log('run | compare: see the top of this file'); process.exit(2); }
process.exit(0);
