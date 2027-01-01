// Renders the showcase examples (docs/SHOWCASE.md) into docs/showcase/<name>.png, one picture each, then
// python tools/showcase/gallery.py lays them out as docs/showcase/gallery.jpg for the README.
//   node tools/showcase/render.mjs [name,name,...]      (default: every name in tools/showcase/shots.json)
// Each entry in shots.json: {name, view?, yaw?, pitch?, zoom?, clip?, t?}. The doc is read from examples/<name>.rig.json
// and copied into models/ as zz_show_<name> for the viewer.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
process.chdir(path.resolve(HERE, '../..'));
const OUT = path.resolve('docs/showcase');
fs.mkdirSync(OUT, { recursive: true });
const { openDoc } = await import('../../core/forge.js');
const { render } = await import('../../core/render.js');
const { startServer } = await import('../../server.js');

const shots = JSON.parse(fs.readFileSync(path.join(HERE, 'shots.json'), 'utf8'));
const want = (process.argv[2] || '').split(',').filter(Boolean);
const todo = want.length ? shots.filter((s) => want.includes(s.name)) : shots;
const srv = await startServer(0, { quiet: true });
let ok = 0;
try {
  for (const s of todo) {
    const doc = `zz_show_${s.name}`;
    const src = JSON.parse(fs.readFileSync(path.join('examples', `${s.name}.rig.json`), 'utf8'));
    fs.writeFileSync(path.join('models', `${doc}.rig.json`), JSON.stringify({ ...src, name: doc }, null, 1));
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const fg = openDoc(doc); await fg.glb();
        const opt = { views: 1, view: s.view || '3/4', width: s.width || 800, height: s.height || 800, zoom: s.zoom ?? 1, out: path.join(OUT, `${s.name}.png`), hash: fg.hash() };
        for (const k of ['yaw', 'pitch', 'clip', 't', 'dark']) if (s[k] != null) opt[k] = s[k];
        await render(srv.address().port, doc, opt);
        ok++; process.stdout.write(`${s.name} `); break;
      } catch (e) {
        if (attempt === 3) console.log(`\n${s.name}: ${e.message.slice(0, 300)}`);
        else await new Promise((r) => setTimeout(r, 3000));
      }
    }
  }
} finally { srv.close(); }
console.log(`\n${ok}/${todo.length} rendered into ${OUT}`);
process.exit(0);
