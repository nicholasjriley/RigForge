// Animated GIFs of the examples for the README: docs/anim/<name>.gif. Needs ffmpeg on the PATH.
//   node tools/showcase/gif.mjs [name,name,...]      (default: every entry of tools/showcase/clips.json)
// Each entry: {name, clip, view?, pitch?, zoom?, focus?, frames?, speed?, dark?, from?, to?, size?}. All frames of a clip are drawn as one
// contact sheet (one page load, one camera), which ffmpeg cuts into tiles. A loop's last frame is left out (it equals the first).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
process.chdir(path.resolve(HERE, '../..'));
const OUT = path.resolve('docs/anim');
fs.mkdirSync(OUT, { recursive: true });
const { openDoc } = await import('../../core/forge.js');
const { render } = await import('../../core/render.js');
const { startServer } = await import('../../server.js');

const glbTime = (glb, name) => { const b = Buffer.from(glb), j = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12))), a = j.animations.find((x) => x.name === name); return Math.max(...a.samplers.map((x) => j.accessors[x.input].max[0])); };
const TILE = 480, TOP = 26, EDGE = 2, COLS = 6; // the sheet writes the time in the top 26 px and a line between tiles
const all = JSON.parse(fs.readFileSync(path.join(HERE, 'clips.json'), 'utf8')), want = (process.argv[2] || '').split(',').filter(Boolean);
const todo = want.length ? all.filter((s) => want.includes(s.name)) : all;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rf-gif-')), srv = await startServer(0, { quiet: true });
let ok = 0;
try {
  for (const s of todo) try {
    const t0 = Date.now(), doc = `zz_show_${s.name}`, src = JSON.parse(fs.readFileSync(`examples/${s.name}.rig.json`, 'utf8'));
    fs.writeFileSync(`models/${doc}.rig.json`, JSON.stringify({ ...src, name: doc }, null, 1));
    const fg = openDoc(doc), solved = fg.state.clips.find((c) => c.name === s.clip);
    if (!solved) throw new Error(`no clip '${s.clip}'`);
    const from = s.from ?? 0, to = s.to ?? solved.duration ?? glbTime(await fg.glb(), s.clip), // (a procedural clip finds its own length)
      loop = solved.loop !== false && s.to == null;
    const n = s.frames || Math.max(8, Math.min(36, Math.round((to - from) * 15))), step = (to - from) / (loop ? n : n - 1);
    const sheet = Array.from({ length: n }, (_, i) => ({ clip: s.clip, t: Number((from + i * step).toFixed(4)), view: s.view || '3/4' }));
    const png = path.join(tmp, `${s.name}.png`), rows = Math.ceil(n / COLS), h = TILE + TOP;
    await render(srv.address().port, doc, { sheet, cols: COLS, width: COLS * TILE, height: rows * h, zoom: s.zoom ?? 1, ...(s.pitch != null ? { pitch: s.pitch } : {}), ...(s.dark ? { dark: true } : {}), ...(s.focus ? { focus: s.focus } : {}), out: png, hash: fg.hash() });
    const px = s.size || 320, fps = (s.speed || 1) / step, gif = path.join(OUT, `${s.name}.gif`), side = TILE - 2 * EDGE;
    const cut = `untile=${COLS}x${rows},crop=${side}:${side}:${EDGE}:${TOP},scale=${px}:${px}:flags=lanczos,setpts=N/${fps.toFixed(4)}/TB,trim=end_frame=${n}`;
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', png, '-vf', `${cut},split[a][b];[a]palettegen=max_colors=128:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle`, '-fps_mode', 'passthrough', '-loop', '0', gif]);
    ok++; console.log(`${s.name}: ${n} frames, ${fps.toFixed(1)} fps, ${(fs.statSync(gif).size / 1024).toFixed(0)} KB, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  } catch (e) { console.log(`${s.name}: ${e.message.slice(0, 400)}`); }
} finally { srv.close(); fs.rmSync(tmp, { recursive: true, force: true }); }
console.log(`${ok}/${todo.length} written to ${OUT}`);
process.exit(ok === todo.length ? 0 : 1);
