// Builds dist/rig-forge-viewer.html: the light viewer in ONE file. It opens with a double-click, with no server, install or
// network: three.js, the page (tools/viewer/) and the models with their LOD levels are all inside.
//   node tools/make-viewer.mjs [--reuse] [--models=a,b]      --reuse keeps the GLBs in dist/viewer/ (for work on the page
//   alone); with --models only those are built again
import fs from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';

process.chdir(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'));
const { Forge } = await import('../core/forge.js'), { MODELS } = await import('./viewer/models.mjs');
const again = process.argv.find((a) => a.startsWith('--models='))?.slice(9).split(','), DIR = 'dist/viewer', read = (f) => fs.readFileSync(f, 'utf8');
fs.mkdirSync(DIR, { recursive: true });

const list = [], data = [];
for (const m of MODELS) {
  const reuse = again ? !again.includes(m.id) : process.argv.includes('--reuse'), t0 = Date.now(), n = 1 + (m.tris ? m.tris.length - 1 : m.lods.length), make = (extra, tris) => new Forge(m.id, { ops: [...m.ops(tris), ...extra] });
  const main = make([], m.tris?.[0]), thin = m.lods && !reuse ? make([{ op: 'add_lods', levels: m.lods }]) : null; let bytes = 0;
  for (let i = 0; i < n; i++) {
    const file = `${DIR}/${m.id}_${i}.glb`;
    if (!reuse || !fs.existsSync(file)) fs.writeFileSync(file, Buffer.from(i === 0 ? await main.glb() : m.tris ? await make([], m.tris[i]).glb() : await (thin || make([{ op: 'add_lods', levels: m.lods }])).lodGlb(i, {}, {})));
    const z = gzipSync(fs.readFileSync(file), { level: 9 }); bytes += z.length;
    data.push(`<script type="text/plain" id="m-${m.id}-${i}">${z.toString('base64')}</script>`);
  }
  // (from the file itself: a clip in which nothing moves is not written)
  const g0 = fs.readFileSync(`${DIR}/${m.id}_0.glb`), clips = JSON.parse(g0.subarray(20, 20 + g0.readUInt32LE(12))).animations.map((a) => a.name), named = m.blends.flatMap((b) => [...(typeof b.base === 'string' ? [b.base] : b.base.speed || b.base.steps.map((s) => s[0])), ...(b.over || []).map((o) => o.clip)]);
  for (const c of named) if (!clips.includes(c)) throw new Error(`${m.id}: a blend names the clip '${c}'; it has ${clips.join(', ')}`);
  list.push({ id: m.id, group: m.group, title: m.title, levels: n, once: main.state.clips.filter((c) => c.loop === false).map((c) => c.name), blends: m.blends });
  console.log(`${m.id}: ${n} levels, ${(bytes / 1024).toFixed(0)} KB packed, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
}

// three.js as data: modules behind an import map. Relative imports have no meaning there, so they become map names.
const js = (f) => read(f).replace(/from\s*'\.\.\/utils\/BufferGeometryUtils\.js'/g, "from 'three/addons/utils/BufferGeometryUtils.js'"), J = 'node_modules/three/examples/jsm/';
const mods = { three: 'node_modules/three/build/three.module.min.js', 'rf-blend': 'tools/viewer/blend.js' };
for (const f of ['controls/OrbitControls.js', 'loaders/GLTFLoader.js', 'utils/BufferGeometryUtils.js', 'environments/RoomEnvironment.js']) mods[`three/addons/${f}`] = J + f;
const map = {}; for (const [k, f] of Object.entries(mods)) { const s = js(f), rel = s.match(/from\s*['"](\.[^'"]+)['"]/); if (rel) throw new Error(`${f} imports ${rel[1]}: give it a name in the import map`); map[k] = 'data:text/javascript;base64,' + Buffer.from(s).toString('base64'); }
const safe = (s) => s.replace(/<\/script/gi, '<\\/script');
const html = read('tools/viewer/page.html').replace('/*IMPORTMAP*/', () => JSON.stringify({ imports: map })).replace('/*APP*/', () => safe(read('tools/viewer/app.js')))
  .replace('<!--DATA-->', () => `<!-- Rig Forge ${JSON.parse(read('package.json')).version}, Apache-2.0. three.js is MIT (c) 2010-2024 three.js authors. -->\n<script type="application/json" id="models-json">${safe(JSON.stringify(list))}</script>\n${data.join('\n')}`);
fs.writeFileSync('dist/rig-forge-viewer.html', html);
console.log(`dist/rig-forge-viewer.html: ${(html.length / 1048576).toFixed(1)} MB, ${list.length} models`);
process.exit(0);
