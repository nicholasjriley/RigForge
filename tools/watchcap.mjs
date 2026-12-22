// node tools/watchcap.mjs <doc> [out.png] [every=250] [cols=4] [w=960] [h=640] [fresh=1]
// A contact sheet of a watched build (web/watch.js): opens the viewer on RF_PORT (default 8480) in headless Chrome,
// presses "Watch build" (the doc is built again and drawn), grabs a frame every `every` ms until the model is back,
// and tiles the frames (each stamped with its time) into one PNG. fresh=1: open the page and watch its first load
// instead (the default "watch when slow" path; needs a doc this server has not built yet). The Agent panel is hidden.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { findChrome } from '../core/render.js';
import { ROOT } from '../core/paths.js';

const [doc, outArg, ...kv] = process.argv.slice(2);
if (!doc) { console.error('usage: node tools/watchcap.mjs <doc> [out.png] [every=250] [cols=4] [w=960] [h=640]'); process.exit(1); }
const o = Object.fromEntries(kv.map((s) => s.split('=')));
const port = Number(process.env.RF_PORT || 8480), every = Number(o.every || 250), cols = Number(o.cols || 4), W = Number(o.w || 960), H = Number(o.h || 640);
const out = path.resolve(outArg || path.join(ROOT, 'out', `${doc}-watch.png`));
const angle = process.env.RF_ANGLE || (process.platform === 'win32' ? 'd3d11' : 'swiftshader');
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'rf-watchcap-'));
const chrome = spawn(findChrome(), ['--headless=new', `--use-angle=${angle}`, ...(angle === 'swiftshader' ? ['--enable-unsafe-swiftshader'] : ['--enable-gpu']),
  '--remote-debugging-port=0', `--user-data-dir=${profile}`, `--window-size=${W},${H}`, '--hide-scrollbars', '--no-first-run', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
const wsUrl = await new Promise((ok, bad) => { let s = ''; chrome.stderr.on('data', (d) => { s += d; const m = /DevTools listening on (ws:\S+)/.exec(s); if (m) ok(m[1]); }); setTimeout(() => bad(new Error('chrome did not start')), 20000); });
const tabs = await (await fetch(wsUrl.replace('ws://', 'http://').replace(/\/devtools\/browser\/.*/, '/json'))).json();
const ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let id = 0; const wait = new Map();
ws.addEventListener('message', (m) => { const j = JSON.parse(m.data); if (j.id && wait.has(j.id)) { wait.get(j.id)(j); wait.delete(j.id); } });
const cdp = (method, params = {}) => new Promise((ok) => { const i = ++id; wait.set(i, ok); ws.send(JSON.stringify({ id: i, method, params })); });
const evalJs = async (expr) => (await cdp('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true })).result?.result?.value;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const shot = async () => { // (fails while a navigation is committing: try again)
  for (let k = 0; ; k++) { const r = await cdp('Page.captureScreenshot', { format: 'jpeg', quality: 80 }); if (r.result?.data) return Buffer.from(r.result.data, 'base64'); if (k > 20) throw new Error('screenshot: ' + JSON.stringify(r.error)); await sleep(100); }
};

try {
  await cdp('Page.enable'); await cdp('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
  await cdp('Page.addScriptToEvaluateOnNewDocument', { source: "addEventListener('DOMContentLoaded', () => { const s = document.createElement('style'); s.textContent = '#agent{display:none!important}'; document.head.append(s); });" });
  let t0 = Date.now();
  await cdp('Page.navigate', { url: `http://localhost:${port}/?doc=${encodeURIComponent(doc)}${o.fresh ? '' : '&watch=off'}` });
  const frames = [];
  if (!o.fresh) {
    for (let k = 0; k < 600 && !(await evalJs('!!(window.__rf && window.__rf.ready)')); k++) await sleep(100);
    await evalJs(`window.__rf.ready = false; document.getElementById('rewatch').click(); true`); // build again, watched
    t0 = Date.now();
  }
  for (;;) {
    const img = await shot();
    frames.push({ t: Date.now() - t0, img });
    if (o.debug) console.error((frames.at(-1).t / 1000).toFixed(2), await evalJs('JSON.stringify({stats: document.getElementById("stats")?.textContent.length, ready: window.__rf?.ready, bw: document.getElementById("bw")?.hidden})'));
    const ready = await evalJs('!!(window.__rf && window.__rf.ready) && !!document.getElementById("bw")?.hidden');
    if (ready && frames.length > 1) break;
    if (Date.now() - t0 > 180000) throw new Error('no model after 3 minutes');
    await sleep(every);
  }
  frames.push({ t: Date.now() - t0, img: await shot() });
  // tile: a plain page of the frames, screenshot at its full size
  const keep = frames.length > 32 ? frames.filter((_, i) => i % Math.ceil(frames.length / 32) === 0 || i === frames.length - 1) : frames;
  const tw = Math.round(W / 2), th = Math.round(H / 2), rows = Math.ceil(keep.length / cols);
  const html = `<body style="margin:0;background:#111;display:grid;grid-template-columns:repeat(${cols},${tw}px);gap:2px">${keep.map((f) =>
    `<div style="position:relative;width:${tw}px;height:${th}px"><img src="data:image/jpeg;base64,${f.img.toString('base64')}" style="width:100%;height:100%"><b style="position:absolute;left:6px;top:4px;color:#fff;font:bold 13px system-ui;text-shadow:0 0 3px #000">${doc} t=${(f.t / 1000).toFixed(2)} s</b></div>`).join('')}</body>`;
  const tmp = path.join(profile, 'sheet.html'); fs.writeFileSync(tmp, html);
  const sw = cols * tw + (cols - 1) * 2, sh = rows * th + (rows - 1) * 2;
  await cdp('Emulation.setDeviceMetricsOverride', { width: sw, height: sh, deviceScaleFactor: 1, mobile: false });
  await cdp('Page.navigate', { url: 'file:///' + tmp.replace(/\\/g, '/') }); await sleep(800);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, Buffer.from((await cdp('Page.captureScreenshot', { format: 'png' })).result.data, 'base64'));
  console.log(JSON.stringify({ out, frames: frames.length, tiles: keep.length, seconds: +((frames.at(-1).t) / 1000).toFixed(2), hash: await evalJs('window.__rf.hash') }));
} finally { ws.close(); chrome.kill(); setTimeout(() => fs.rm(profile, { recursive: true, force: true }, () => {}), 1500); }
