// Contact sheets: N frames of a clip in one image, rendered one at a time through the running rig-forge viewer.
//   node scifi/filmstrip.mjs <doc> <viewerPort> [--clips a,b] [--frames 8] [--views views.json]
// viewerPort: the "viewer" port from the rig-forge MCP `info` tool. views.json: { clip: {yaw, pitch, zoom, view, times:[s,..], focus:{box:[[lo],[hi]]}|{bones:[..]}, follow:{at:[x,y,z], radius}}, "*": {...} }
// follow: the camera rides with the clip's root motion (`at` is the framed point at root 0), so a flying model stays large in every frame.
// Writes out/scifi/<doc>_<clip>.png. One Chrome at a time; a sheet of 8 costs 8 short renders.
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { openDoc, ROOT } from '../core/forge.js';
import { render } from '../core/render.js';
import { clipSampler } from '../core/anim.js';

const argv = process.argv.slice(2);
const flag = (n) => { const i = argv.indexOf(`--${n}`); return i < 0 ? null : argv[i + 1]; };
const [doc, port] = argv;
if (!doc || !port) { console.error('usage: node scifi/filmstrip.mjs <doc> <viewerPort> [--clips a,b] [--frames 8] [--views views.json]'); process.exit(2); }
const fg = openDoc(doc), clips = fg.state.clips;
const want = flag('clips') ? flag('clips').split(',') : clips.map((c) => c.name);
const frames = Number(flag('frames') || 8), viewsFile = flag('views');
const views = viewsFile ? JSON.parse(fs.readFileSync(viewsFile, 'utf8')) : {};
const CELL = [520, 390], COLS = 4, ROWS = Math.ceil(frames / COLS), LABEL = 26;
await fg.glb(); // the viewer serves this doc's GLB; build it once before the first shot
const outDir = path.join(ROOT, 'out', 'scifi');
fs.mkdirSync(outDir, { recursive: true });
for (const name of want) {
  const c = clips.find((x) => x.name === name);
  if (!c) { console.log(`no clip '${name}'`); continue; }
  // a view may list its own `times` (seconds): fast events such as a recoil fall between evenly spaced frames
  const { times, follow, ...v } = { views: 1, view: '3/4', ...(views['*'] || {}), ...(views[name] || {}) };
  const D = c.duration, comp = [];
  for (let i = 0; i < frames; i++) {
    const t = times ? Math.min(D, times[Math.min(i, times.length - 1)]) : frames > 1 ? (D * i) / (frames - 1) : 0;
    const tmp = path.join(ROOT, 'data', 'renders', `strip-${process.pid}-${i}.png`);
    const rootAt = follow ? clipSampler(c, fg.state.bones).fn(t).root || [0, 0, 0] : null;
    const fv = follow ? { focus: { box: [follow.at.map((x, k) => x + rootAt[k] - follow.radius), follow.at.map((x, k) => x + rootAt[k] + follow.radius)] } } : {}; // core render takes a box, not {at, radius}
    const { png } = await render(Number(port), doc, { ...v, ...fv, clip: name, t, width: CELL[0] * 2, height: CELL[1] * 2, out: tmp, hash: fg.hash() });
    try { fs.unlinkSync(tmp); } catch {}
    const x = (i % COLS) * CELL[0], y = Math.floor(i / COLS) * (CELL[1] + LABEL);
    // contain, not the default cover: a screenshot of another aspect must not lose the ends of the model
    comp.push({ input: await sharp(png).resize(CELL[0], CELL[1], { fit: 'contain', background: '#282c34' }).png().toBuffer(), left: x, top: y + LABEL });
    const svg = `<svg width="${CELL[0]}" height="${LABEL}"><rect width="100%" height="100%" fill="#14161a"/><text x="8" y="18" font-family="Arial" font-size="15" fill="#e8e6df">${name}  t=${t.toFixed(2)} s</text></svg>`;
    comp.push({ input: Buffer.from(svg), left: x, top: y });
  }
  const out = path.join(outDir, `${doc}_${name}.png`);
  await sharp({ create: { width: COLS * CELL[0], height: ROWS * (CELL[1] + LABEL), channels: 3, background: '#14161a' } }).composite(comp).png({ compressionLevel: 8 }).toFile(out);
  console.log(`${out}  (${frames} frames, ${D} s)`);
}
process.exit(0);
