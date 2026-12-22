// Contact sheets of the shipped bases: renders each base doc (models/zz_base_<type>.rig.json, written by the harness)
// at 3/4 view into sheets/<type>.png, then stitch.py lays them out in labelled grids.
//   node sheet.mjs [type,type,...]      (default: every rig-forge/bases/*.json)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
process.chdir(path.resolve(HERE, '../..'));
const OUT = path.resolve(HERE, '../../data/base-sheets');
fs.mkdirSync(OUT, { recursive: true });
const { openDoc } = await import('../../core/forge.js');
const { render } = await import('../../core/render.js');
const { startServer } = await import('../../server.js');

const want = (process.argv[2] || '').split(',').filter(Boolean);
const types = want.length ? want : fs.readdirSync('bases').filter((f) => f.endsWith('.json')).map((f) => f.replace(/\.json$/, '')).sort();
const srv = await startServer(0, { quiet: true });
let ok = 0;
try {
  for (const t of types) {
    const doc = `zz_base_${t}`, file = path.join('models', `${doc}.rig.json`);
    if (!fs.existsSync(file)) { // a base without its render doc (the older hand-made ones): write one from the base
      const b = JSON.parse(fs.readFileSync(path.join('bases', `${t}.json`), 'utf8'));
      fs.writeFileSync(file, JSON.stringify({ format: 'rig-forge/1', name: doc, ops: b.ops }, null, 1));
    }
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const fg = openDoc(doc); await fg.glb();
        await render(srv.address().port, doc, { views: 1, view: '3/4', width: 360, height: 360, zoom: 0.8, out: path.join(OUT, `${t}.png`), hash: fg.hash() });
        ok++; process.stdout.write(`${t} `); break;
      } catch (e) {
        // (the headless viewer sometimes misses a request on a busy machine: wait and try again)
        if (attempt === 3) console.log(`\n${t}: ${e.message.slice(0, 200)}`);
        else await new Promise((r) => setTimeout(r, 3000));
      }
    }
  }
} finally { srv.close(); }
console.log(`\n${ok}/${types.length} rendered into ${OUT}`);
process.exit(0); // (the headless browser / server sockets would keep node alive)
