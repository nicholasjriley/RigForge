// The picture of one person at four levels of detail for the README: docs/anim/levels.jpg.   node tools/showcase/levels.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

process.chdir(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..'));
const { openDoc } = await import('../../core/forge.js');
const { render } = await import('../../core/render.js');
const { startServer } = await import('../../server.js');
const W = 340, H = 560, PX = 760, doc = 'zz_show_levels', src = JSON.parse(fs.readFileSync('examples/detective.rig.json', 'utf8'));
fs.writeFileSync(`models/${doc}.rig.json`, JSON.stringify({ ...src, name: doc, ops: [...src.ops, { op: 'add_lods', levels: [0.5, 0.25, 0.1], people: true }] }));
const f = openDoc(doc), r = await f.check({ flex: false }), tris = [r.stats.tris, ...r.lods.map((l) => l.tris)], tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rf-lv-')), srv = await startServer(0, { quiet: true }), tiles = [];
try {
  for (let i = 0; i < 4; i++) {
    const out = path.join(tmp, `${i}.png`);
    await render(srv.address().port, doc, { views: 1, view: '3/4', width: PX, height: PX, zoom: 1.08, clip: 'think', t: 1.2, ...(i ? { lod: i } : {}), out, hash: f.hash() });
    const label = Buffer.from(`<svg width="${W}" height="44"><text x="${W / 2}" y="28" text-anchor="middle" font-family="Arial" font-size="19" font-weight="bold" fill="#e8eaf0">${tris[i].toLocaleString('en-US')} triangles</text></svg>`);
    const pic = await sharp(out).extract({ left: Math.round((PX - W * 1.25) / 2) - 10, top: 50, width: Math.round(W * 1.25), height: Math.round(H * 1.25) }).resize(W, H).toBuffer();
    tiles.push({ input: pic, left: i * W, top: 0 }, { input: label, left: i * W, top: H });
  }
  await sharp({ create: { width: W * 4, height: H + 44, channels: 3, background: '#292d36' } }).composite(tiles).jpeg({ quality: 86 }).toFile('docs/anim/levels.jpg');
} finally { srv.close(); fs.rmSync(tmp, { recursive: true, force: true }); fs.rmSync(`models/${doc}.rig.json`, { force: true }); }
console.log(tris.join(' / ')); process.exit(0);
