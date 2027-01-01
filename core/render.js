// Headless-Chrome screenshot of the viewer -> PNG Buffer. Needs a running rig-forge HTTP server.
import { execFile, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { RENDERS, BROWSERS, ROOT } from './paths.js';
import { createHash } from 'node:crypto';
import { decodePng } from './textures.js';
import { png as encodePng } from './bake.js';

// ---------- finding a browser (looked up per render, so `rig-forge install-browser` works without a restart) ----------
// Order: RF_CHROME, a chrome-headless-shell that install-browser downloaded, then installed Chrome / Chromium / Edge /
// Brave in their usual places and on PATH. Any Chromium works: the viewer only needs WebGL2.
function headlessShells() {
  const base = path.join(BROWSERS, 'chrome-headless-shell'), exe = process.platform === 'win32' ? 'chrome-headless-shell.exe' : 'chrome-headless-shell';
  const found = [];
  try {
    for (const v of fs.readdirSync(base).sort().reverse()) { // <platform>-<build>/chrome-headless-shell-<platform>/<exe>
      for (const d of fs.readdirSync(path.join(base, v))) { const p = path.join(base, v, d, exe); if (fs.existsSync(p)) found.push(p); }
    }
  } catch {}
  return found;
}
function onPath(names) {
  const dirs = (process.env.PATH || '').split(path.delimiter).filter(Boolean);
  for (const n of names) for (const d of dirs) { const p = path.join(d, n); try { if (fs.statSync(p).isFile()) return p; } catch {} }
  return null;
}
function installed() {
  const home = os.homedir();
  if (process.platform === 'win32') {
    const roots = [process.env.PROGRAMFILES || 'C:/Program Files', process.env['PROGRAMFILES(X86)'] || 'C:/Program Files (x86)', process.env.LOCALAPPDATA || path.join(home, 'AppData/Local')];
    const rel = ['Google/Chrome/Application/chrome.exe', 'Chromium/Application/chrome.exe', 'Microsoft/Edge/Application/msedge.exe', 'BraveSoftware/Brave-Browser/Application/brave.exe'];
    return rel.flatMap((r) => roots.map((x) => path.join(x, r)));
  }
  if (process.platform === 'darwin') {
    const apps = [['Google Chrome', 'Google Chrome'], ['Chromium', 'Chromium'], ['Microsoft Edge', 'Microsoft Edge'], ['Brave Browser', 'Brave Browser'], ['Google Chrome Canary', 'Google Chrome Canary']];
    return apps.flatMap(([app, bin]) => ['/Applications', path.join(home, 'Applications')].map((d) => path.join(d, `${app}.app/Contents/MacOS/${bin}`)));
  }
  const p = onPath(['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge', 'microsoft-edge-stable', 'brave-browser']);
  return [...(p ? [p] : []), '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/snap/bin/chromium', '/opt/google/chrome/chrome'];
}
// The poses of one clip on a sheet: the times asked for, else `frames` of them evenly spaced, else the one time `t`,
// else four. (A list of views with t gave four other poses, batch b1214.)
export function sheetTimes(duration, { times, t, frames } = {}) {
  if (times != null) return [times].flat();
  if (t != null && !frames) return [t];
  const n = Math.max(1, Math.round(frames || 4));
  return Array.from({ length: n }, (_, i) => +((duration * i) / n).toFixed(4));
}

// How a contact sheet is laid out. rowsOf: [{clip, times}], views: names. Rows are clips and columns times x views; one
// clip seen from several views gets a row per view instead. More than SHEET_COLS across wraps onto further rows (by a
// divisor of the row where there is one, so each clip or view still starts a row).
export const SHEET_COLS = 6;
export function sheetGrid(rowsOf, views, size = null) {
  const byView = rowsOf.length === 1 && views.length > 1 && rowsOf[0].times.length > 1;
  const rows = byView ? views.map((view) => rowsOf[0].times.map((t) => ({ clip: rowsOf[0].clip, t, view })))
    : rowsOf.map((r) => r.times.flatMap((t) => views.map((view) => ({ clip: r.clip, t, view }))));
  const cells = rows.flat(), wide = Math.max(...rows.map((r) => r.length)), even = rows.every((r) => r.length === wide);
  const square = Math.min(SHEET_COLS, Math.ceil(Math.sqrt(cells.length)));
  let cols = !even ? square : wide <= SHEET_COLS ? wide : [6, 5, 4, 3, 2].find((d) => wide % d === 0) ?? square;
  const one = rows.length === 1;
  if (even && size) {
    // the canvas is fixed: the columns whose tiles draw the model largest (a tile is worth its width, or 4/3 of its
    // height). Rows that mean something (a clip, a view) still start a row, and move only for a clearly better fit.
    const fit = (c) => Math.min(size.width / c, (size.height / Math.ceil(cells.length / c)) * 4 / 3), empty = (c) => Math.ceil(cells.length / c) * c - cells.length;
    let best = null;
    for (let c = 1; c <= Math.min(wide, SHEET_COLS); c++) if ((one || wide % c === 0) && (best == null || fit(c) > fit(best) + 1e-6 || (fit(c) > fit(best) - 1e-6 && empty(c) < empty(best)))) best = c;
    if (best != null && (one || fit(best) > fit(cols) * 1.25)) cols = best;
  } else if (one && even && (wide === 5 || wide === 6)) cols = 3;
  return { cells, cols, rows: Math.ceil(cells.length / cols) };
}

export function findChrome() {
  if (process.env.RF_CHROME) return process.env.RF_CHROME;
  return [...headlessShells(), ...installed()].find((p) => fs.existsSync(p)) || null;
}
export const NO_BROWSER = 'no Chrome, Chromium, Edge or Brave found for renders. Fix: run `rig-forge install-browser` once (in a git clone: `node cli.js install-browser`; the Setup of a portable package offers it) (downloads chrome-headless-shell, about 100 MB, into ' + BROWSERS + '), or set RF_CHROME to a Chromium-based browser. Until then the look tool gives text views of the model without a browser';

// A Linux box without Chrome's system libraries (bare Ubuntu/Debian, containers, WSL): say which and how to add them,
// instead of the loader's raw error. `fatal`: another GPU mode can't help.
export function missingLibs(chrome, stderr = '') {
  const libs = [...String(stderr).matchAll(/error while loading shared libraries: (\S+?):/g)].map((m) => m[1]);
  if (!libs.length) return null;
  const e = new Error(`the browser for renders (${chrome}) can't start: this system lacks ${libs.join(', ')}. `
    + 'Debian/Ubuntu: sudo apt-get install -y libnss3 libatk-bridge2.0-0 libgbm1 libxkbcommon0 libasound2t64 (or: npx @puppeteer/browsers install chrome-headless-shell@stable --install-deps). '
    + 'Fedora: sudo dnf install nss atk at-spi2-atk mesa-libgbm libxkbcommon alsa-lib. Until then the look tool gives text views without a browser');
  e.fatal = true;
  return e;
}
// Linux: the shared libraries `chrome` needs that the system lacks (ldd), [] elsewhere or when ldd is missing.
export function lddMissing(chrome) {
  if (process.platform !== 'linux' || !chrome) return [];
  try { return [...execFileSync('ldd', [chrome], { encoding: 'utf8' }).matchAll(/^\s*(\S+) => not found/gm)].map((m) => m[1]); } catch { return []; }
}

// GPU path per system. Windows: ANGLE on D3D11 (fast, what this was tuned on). macOS: Chrome's default (Metal).
// Linux and anything without a GPU: SwiftShader, Chrome's software WebGL (slower but always there). RF_ANGLE overrides
// (d3d11 | metal | gl | vulkan | swiftshader | default).
function gpuArgs(angle) {
  if (angle === 'default') return [];
  if (angle === 'swiftshader') return ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
  return [`--use-angle=${angle}`, '--enable-gpu'];
}
const defaultAngle = () => process.env.RF_ANGLE || (process.platform === 'win32' ? 'd3d11' : process.platform === 'darwin' ? 'default' : 'swiftshader');

// A baked texture over 1024 px is still decoding when headless Chrome takes its picture (a blank frame): pictures are
// drawn from a 1024 bake, which is finer than they are anyway. -> 1024, or undefined to draw the doc's own
export const previewTextureSize = (settings) => (settings.textures === 'bake' && settings.textureSize > 1024 ? 1024 : undefined);

export function viewUrl(port, doc, o = {}) {
  // a view on its own (view: 'right', no views) is one picture: the 4-view sheet ignored it without a word (round 1)
  const q = new URLSearchParams({ doc, hud: '0', views: String(o.views ?? (o.view || o.yaw != null ? 1 : 4)) });
  for (const k of ['mode', 'bone', 'clip', 't', 'flex', 'axis', 'deg', 'yaw', 'view', 'pitch', 'zoom', 'quad', 'morph', 'fbox', 'fbones', 'cols', 'textures', 'textureSize', 'cut', 'dark']) if (o[k] != null && o[k] !== '') q.set(k, String(o[k]));
  // a contact sheet: cells [{clip, t, view}] -> one tile each (one page load for clips x times x views)
  if (Array.isArray(o.sheet) && o.sheet.length) q.set('sheet', o.sheet.map((c) => `${c.clip || ''}@${c.t ?? 0}@${c.view || '3/4'}`).join(';'));
  if (o.labels) q.set('labels', '1');
  // focus: {box:[[lo],[hi]], bones:[...]} (resolved by inspect) or a plain "x0,y0,z0,x1,y1,z1" / bone list string
  if (typeof o.focus === 'string') { // '"x0,y0,z0,x1,y1,z1"' (a box) or 'boneA,boneB' (their skin)
    const nums = o.focus.split(',').map(Number);
    if (nums.length === 6 && nums.every(Number.isFinite)) q.set('fbox', nums.join(',')); else q.set('fbones', o.focus);
  } else if (o.focus != null && !o.focus.box && !o.focus.bones && Array.isArray(o.focus.at) && o.focus.at.length === 3) { // {at: [x,y,z], radius}: a box round a point (the MCP tool resolves joint refs)
    const r = o.focus.radius > 0 ? o.focus.radius : 0.2;
    q.set('fbox', [...o.focus.at.map((v) => v - r), ...o.focus.at.map((v) => v + r)].join(','));
  } else if (o.focus != null) {
    if (!o.focus.box && !o.focus.bones?.length) throw new Error(`render focus: expected {box: [[x0,y0,z0],[x1,y1,z1]]}, {bones: [...]}, or a string of 6 numbers / bone names; got ${JSON.stringify(o.focus)} (the MCP render tool also takes {at, radius}, a shape id or a part name)`);
    if (o.focus.box) q.set('fbox', o.focus.box.flat().join(','));
    if (o.focus.bones?.length) q.set('fbones', o.focus.bones.join(','));
  }
  // render cut: a focus POINT is where the section plane goes (a big radius put the plane in front of the whole model)
  if (o.cut && Array.isArray(o.focus?.at) && o.focus.at.length === 3) q.set('cutat', o.focus.at.join(','));
  if (o.morphs && Object.keys(o.morphs).length) q.set('morph', Object.entries(o.morphs).map(([k, w]) => `${k}:${w}`).join(','));
  if (typeof o.attach === 'string' && o.attach) q.set('attach', o.attach); // tools/shot.mjs attach=grip.R:sword
  else if (o.attach && Object.keys(o.attach).length) q.set('attach', Object.entries(o.attach).map(([k, d]) => `${k}:${d}`).join(','));
  if (o.lod) q.set('lod', String(o.lod));
  return `http://localhost:${port}/?${q}`;
}

// The viewer on `port` must serve THIS doc (same models folder): otherwise the page renders nothing and the
// screenshot is a blank PNG that looks like success. o.hash (the caller's op-list hash) also catches a stale copy.
async function viewerHas(port, doc, hash) {
  // (a viewer that is just starting or restarting gets a moment: this error was 44 of 57 failed renders)
  let r;
  for (let tries = 0; ; tries++) {
    try { r = await fetch(`http://localhost:${port}/api/doc/${encodeURIComponent(doc)}/summary`); break; }
    catch { if (tries >= 4) throw new Error(`no rig-forge viewer answers on port ${port}`); await new Promise((ok) => setTimeout(ok, 250 * (tries + 1))); }
  }
  if (!r.ok) throw new Error(`the viewer on port ${port} has no doc '${doc}': it serves another models folder (RF_MODELS). Point RF_PORT at your own viewer`);
  const s = await r.json();
  if (hash && s.hash !== hash) throw new Error(`the viewer on port ${port} serves a different '${doc}' (op hash ${s.hash}, yours ${hash}): another models folder. Point RF_PORT at your own viewer`);
}

// Build the model before Chrome starts: while the server is busy meshing (5 s and more) it answers nothing, and headless
// Chrome's virtual clock got stuck on the open request until the 60 s timeout. The page then gets the cached file.
// A build that fails is left to the page, which says why.
async function buildFirst(port, doc, o) {
  const q = new URLSearchParams();
  if (o.lod) q.set('lod', String(o.lod));
  if (o.textures) q.set('textures', String(o.textures));
  try { await (await fetch(`http://localhost:${port}/api/doc/${encodeURIComponent(doc)}/glb?${q}`)).arrayBuffer(); } catch {}
}

let gpuWorked = false, softwareOnly = false; // what this process has learned about the GPU path (see render)
export async function render(port, doc, o = {}) {
  const CHROME = findChrome();
  if (!CHROME) throw new Error(NO_BROWSER);
  const shell = /chrome-headless-shell/i.test(path.basename(CHROME));
  await viewerHas(port, doc, o.hash);
  await buildFirst(port, doc, o);
  const w = o.width || 1200, h = o.height || 900;
  // Chrome opens no window under 500 px wide: it laid the page out 500 wide and cut the right side off the shot. So a
  // narrower picture is drawn at its own width (vw) in a 500 px window and cropped.
  const narrow = w < 500;
  const dir = RENDERS;
  fs.mkdirSync(dir, { recursive: true });
  // the op-list hash is in the file name and inside the PNG, so a picture can be tied to the model that made it
  const out = path.resolve(o.out || path.join(dir, `${doc}-${o.hash ? o.hash + '-' : ''}${Date.now()}.png`));
  try { fs.unlinkSync(out); } catch {}
  const shoot = (budget, angle) => {
    try { fs.unlinkSync(out); } catch {}
    const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'rig-forge-chrome-'));
    const args = [shell ? '--headless' : '--headless=new', ...gpuArgs(angle), '--hide-scrollbars', '--no-first-run', '--no-default-browser-check',
      // root in a container / CI box: Chrome refuses to start sandboxed as root
      ...(process.getuid?.() === 0 ? ['--no-sandbox'] : []),
      `--user-data-dir=${profile}`, `--window-size=${Math.max(500, w)},${h}`, `--virtual-time-budget=${budget}`, `--screenshot=${out}`, viewUrl(port, doc, o) + (narrow ? `&vw=${w}` : '')];
    return new Promise((ok, bad) => {
      execFile(CHROME, args, { timeout: 60000 }, (err, _o, stderr) => {
        setTimeout(() => fs.rm(profile, { recursive: true, force: true }, () => {}), 2000);
        if (!fs.existsSync(out)) return bad(missingLibs(CHROME, stderr) || err || new Error('no screenshot written'));
        let shot = fs.readFileSync(out);
        if (narrow) { shot = cropWidth(shot, w); fs.writeFileSync(out, shot); }
        ok({ path: out, png: shot });
      });
    });
  };
  // A frame of one flat colour means the page never drew the model (it was still loading a big baked GLB, or the
  // viewer was restarting): try once more with a longer budget, then say so instead of returning a blank image.
  // A browser that won't start or draw on the GPU path (no GPU, odd drivers, a VM) gets one software (SwiftShader) try.
  // So does one that starts but draws nothing there, twice (Windows without a GPU: a server, a VM). Until a GPU picture
  // has worked in this process, that software success is remembered, so the next render doesn't try the GPU again.
  const angle = softwareOnly ? 'swiftshader' : defaultAngle();
  let r;
  let used = angle;
  try { r = await shoot(9000, angle); }
  catch (e) { if (angle === 'swiftshader' || e.fatal) throw e; used = 'swiftshader'; r = await shoot(25000, used); }
  if (blankPng(r.png)) r = await shoot(25000, used); // usually still loading a big baked GLB: same path, longer budget
  if (blankPng(r.png) && used !== 'swiftshader') { used = 'swiftshader'; r = await shoot(25000, used); }
  if (!blankPng(r.png)) { if (used !== 'swiftshader') gpuWorked = true; else if (!gpuWorked) softwareOnly = true; }
  if (!blankPng(r.png) && o.hash) { r.png = stampPng(r.png, { doc, hash: o.hash, code: codeGen(), at: new Date().toISOString(), ...(o.clip ? { clip: o.clip, t: o.t ?? 0 } : {}), ...(o.sheet ? { sheet: o.sheet.length } : {}), ...(o.textures ? { textures: o.textures } : {}) }); fs.writeFileSync(r.path, r.png); }
  if (blankPng(r.png)) throw new Error(`render of '${doc}' came back blank on every try: the viewer did not draw the model in time. A large baked texture (settings textureSize ${'>'} 1024) or a very heavy model can do this; try again, use views:1, or lower textureSize`);
  return r;
}
function cropWidth(shot, w) {
  const img = decodePng(shot);
  if (img.w <= w) return shot;
  const px = new Uint8Array(w * img.h * 3);
  for (let y = 0; y < img.h; y++) for (let x = 0; x < w * 3; x++) px[y * w * 3 + x] = Math.round(img.rgb[y * img.w * 3 + x] * 255);
  return encodePng(px, w, img.h);
}
// ---------- hash-stamped renders: a tEXt chunk 'rigforge' = {doc, hash, at, ...} right after IHDR ----------
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (buf) => { let c = 0xffffffff; for (let i = 0; i < buf.length; i++) c = CRC[(c ^ buf[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
export function stampPng(png, info) {
  const data = Buffer.concat([Buffer.from('rigforge\0', 'latin1'), Buffer.from(JSON.stringify(info), 'latin1')]), head = Buffer.from('tEXt', 'latin1');
  const chunk = Buffer.alloc(12 + data.length);
  chunk.writeUInt32BE(data.length, 0); head.copy(chunk, 4); data.copy(chunk, 8); chunk.writeUInt32BE(crc32(Buffer.concat([head, data])), 8 + data.length);
  const at = 8 + 12 + png.readUInt32BE(8); // after the signature and the IHDR chunk
  return Buffer.concat([png.subarray(0, at), chunk, png.subarray(at)]);
}
// -> {doc, hash, at, ...} of a render this tool made, or null
export function renderInfo(png) {
  try {
    for (let p = 8; p + 12 <= png.length;) {
      const n = png.readUInt32BE(p), type = png.toString('latin1', p + 4, p + 8);
      if (type === 'tEXt' && png.toString('latin1', p + 8, p + 17) === 'rigforge\0') return JSON.parse(png.toString('latin1', p + 17, p + 8 + n));
      if (type === 'IDAT' || type === 'IEND') break;
      p += 12 + n;
    }
  } catch {}
  return null;
}
// RF-178 the code generation a render was drawn by: package version + a hash of core/ source mtimes (sizes too), so a
// render made before a code reload (same op hash, different build code) lists as stale. Re-read at most once a second.
let codeMemo = { t: 0, v: null };
export function codeGen() {
  if (codeMemo.v && Date.now() - codeMemo.t < 1000) return codeMemo.v;
  const h = createHash('sha1');
  let ver = '?'; try { ver = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version || '?'; } catch {}
  const walk = (d) => { let names = []; try { names = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of names.sort((a, b) => (a.name < b.name ? -1 : 1))) { const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p); else if (/\.m?js$/.test(e.name)) { try { const st = fs.statSync(p); h.update(`${e.name}:${st.mtimeMs}:${st.size}|`); } catch {} } } };
  walk(path.join(ROOT, 'core'));
  codeMemo = { t: Date.now(), v: `${ver}+${h.digest('hex').slice(0, 8)}` };
  return codeMemo.v;
}
// The renders of a doc (or all), newest first, each marked stale when the doc has changed since. hashOf(doc) -> current hash.
// codeOf() -> the current code generation (default codeGen; null skips it): a render stamped by other code is stale too
// (staleBy: 'ops' | 'code'); renders stamped before the code field existed are judged by the op hash alone.
export function listRenders({ doc = null, dir = RENDERS, hashOf = null, files = null, codeOf = codeGen } = {}) {
  const list = files || (fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.png')).map((f) => path.join(dir, f)) : []);
  const out = [];
  for (const f of list) {
    let info = null; try { info = renderInfo(fs.readFileSync(f)); } catch { out.push({ path: f, error: 'cannot read' }); continue; }
    if (!info) { if (files) out.push({ path: f, stamped: false }); continue; }
    if (doc && info.doc !== doc) continue;
    let now = null; try { now = hashOf ? hashOf(info.doc) : null; } catch {}
    const code = info.code && codeOf ? codeOf() : null, codeStale = !!(code && code !== info.code);
    out.push({ path: f, doc: info.doc, hash: info.hash, at: info.at, ...(info.code ? { code: info.code } : {}), ...(info.clip ? { clip: info.clip, t: info.t } : {}), ...(now ? { stale: now !== info.hash || codeStale, ...(now !== info.hash ? { current: now, staleBy: 'ops' } : codeStale ? { staleBy: 'code', currentCode: code } : {}) } : {}) });
  }
  return out.sort((a, b) => String(b.at || '').localeCompare(String(a.at || '')));
}

// a screenshot whose sample grid is one of the viewer's own backgrounds: the scene (#2a2e36), the page (#1d2026), or pure
// black or white (a canvas that drew nothing). A close-up that fills the frame with one object's tones is a picture: a
// dark tyre at zoom 4 was refused as blank before (its tones are all within a few levels of one another, but not a background)
// So is the page with a white box on it and nothing else: Chrome's placeholder (with a small grey icon) for a canvas whose
// GPU context was lost. A drawn scene always shows some of its own background or a model.
const VIEWER_BLANK = [[42, 46, 54], [29, 32, 38], [0, 0, 0], [255, 255, 255]], PAGE = VIEWER_BLANK[1], WHITE = VIEWER_BLANK[3];
export function blankPng(png) {
  let img;
  try { img = decodePng(png); } catch { return false; } // unknown PNG flavour: don't second-guess it
  const samples = [];
  for (let y = 0; y < img.h; y += Math.max(1, Math.floor(img.h / 40))) for (let x = 0; x < img.w; x += Math.max(1, Math.floor(img.w / 40))) {
    const i = (y * img.w + x) * 3;
    samples.push([img.rgb[i] * 255, img.rgb[i + 1] * 255, img.rgb[i + 2] * 255]);
  }
  const is = (s, bg) => s.every((v, k) => Math.abs(v - bg[k]) <= 3);
  if (samples.some((s) => is(s, PAGE)) && samples.filter((s) => is(s, PAGE) || is(s, WHITE)).length >= samples.length * 0.99) return true;
  return VIEWER_BLANK.some((bg) => samples.every((s) => is(s, bg)));
}
