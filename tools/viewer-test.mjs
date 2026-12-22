// Opens dist/rig-forge-viewer.html from disk in headless Chrome (no server) and checks every model, level and blend.
//   node tools/viewer-test.mjs [file.html] [--shots=dir] [--models=a,b]      needs Node 22 (WebSocket) and Chrome
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { findChrome } from '../core/render.js';

const arg = (k) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3), shots = arg('shots'), only = arg('models')?.split(',');
const file = path.resolve(process.argv.slice(2).find((a) => !a.startsWith('--')) || path.join(path.dirname(fileURLToPath(import.meta.url)), '../dist/rig-forge-viewer.html'));
const chrome = findChrome(); if (!chrome) { console.log('no Chrome found'); process.exit(1); }
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'rf-viewer-')); let bad = 0;
const ok = (v, m) => { if (!v) { bad++; console.log(`${process.env.GITHUB_ACTIONS ? '::error::' : 'FAIL '}${m}`); } else console.log(`ok    ${m}`); };
const proc = spawn(chrome, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--hide-scrollbars', '--window-size=1280,800', '--enable-unsafe-swiftshader', ...(process.platform === 'linux' ? ['--no-sandbox'] : []), ...(process.env.RF_ANGLE ? [`--use-angle=${process.env.RF_ANGLE}`] : []), 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
const wsUrl = await new Promise((res, rej) => { let s = ''; proc.stderr.on('data', (d) => { s += d; const m = s.match(/DevTools listening on (ws:\S+)/); if (m) res(m[1]); }); setTimeout(() => rej(new Error('Chrome did not start: ' + s.slice(-400))), 30000).unref(); });
const target = (await (await fetch(`http://${new URL(wsUrl).host}/json`)).json()).find((t) => t.type === 'page'), ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r) => { ws.onopen = r; });
let seq = 0; const wait = new Map(), errors = [];
ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id) { wait.get(m.id)?.(m); wait.delete(m.id); } else if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text); else if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') errors.push(m.params.entry.text); };
const send = (method, params = {}) => new Promise((r) => { const id = ++seq; wait.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
const run = async (expression) => { const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (r.result.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text); return r.result.result.value; };
const shot = async (name) => { if (!shots) return; fs.mkdirSync(shots, { recursive: true }); await run('rfv.draw()'); const r = await send('Page.captureScreenshot', { format: 'jpeg', quality: 88 }); fs.writeFileSync(path.join(shots, `${name}.jpg`), Buffer.from(r.result.data, 'base64')); };

try {
  await send('Runtime.enable'); await send('Log.enable'); await send('Page.enable'); await send('Network.enable'); await send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 });
  await send('Page.navigate', { url: pathToFileURL(file).href });
  for (let i = 0; i < 120 && !(await run('!!window.rfv?.ready').catch(() => false)); i++) await new Promise((r) => setTimeout(r, 250));
  ok(await run('!!window.rfv?.ready'), `the page opens from disk with no network (${(fs.statSync(file).size / 1048576).toFixed(1)} MB)`);
  const list = await run('rfv.LIST.map((m) => ({ id: m.id, levels: m.levels, blends: m.blends.map((b) => b.name) }))');
  for (const m of list.filter((x) => !only || only.includes(x.id))) {
    await run(`rfv.S.playing = false, rfv.show(rfv.LIST.find((m) => m.id === '${m.id}'))`);
    const tris = await run('rfv.S.levels.map((l) => l.tris)');
    ok(tris.length === m.levels && tris.every((t, i) => !i || t < tris[i - 1] * 0.8), `${m.id}: ${m.levels} levels, each at least a fifth lighter (${tris.join(' > ')} tris)`);
    // every blend: finite poses, a bone's shares add up to 1, no jump between two frames, levels in the same pose
    const rep = await run(`(() => { const T = rfv.THREE, out = [], q = new T.Quaternion();
      for (const r of rfv.S.recipes) { rfv.play(r); if (rfv.S.recipe !== r) throw new Error(\`'\${r.name}' does not play: \${document.getElementById('msg').textContent}\`); rfv.S.from = null; const P = rfv.S.levels.map((l) => l.player), bones = []; rfv.S.levels[0].root.traverse((o) => { if (o.isBone) bones.push(o); });
        const n = Math.ceil(Math.max(8, P[0].duration(r) || 8) * 60), prev = new Map(), alt = rfv.S.levels.at(-1).root; let nan = 0, jump = [0], share = 0, apart = 0;
        for (let i = 0; i < n; i++) { P[0].pose(i / 60, i / n); if (i % 30 === 0) { P.at(-1).pose(i / 60, i / n); }
          for (const b of bones) { if (!Number.isFinite(b.quaternion.x + b.position.y)) nan++; const o = prev.get(b); if (o) { const a = T.MathUtils.radToDeg(o.angleTo(b.quaternion)); const cut = r.base.steps?.[0][2] === 0 && i > 1 && (i / 60) % P[0].duration(r) < 1 / 60 + 1e-6; if (a > jump[0] && !cut && !(r.solo && r.once && i / 60 > P[0].duration(r))) jump = [a, b.name, +(i / 60).toFixed(2)]; o.copy(b.quaternion); } else prev.set(b, b.quaternion.clone()); }
          if (i % 30 === 0 && !r.base.speed) for (const b of bones) { const c = alt.getObjectByName(b.name); if (c) apart = Math.max(apart, T.MathUtils.radToDeg(c.quaternion.angleTo(b.quaternion))); } }
        out.push({ name: r.name, solo: !!r.solo, nan, jump, apart: +apart.toFixed(2) }); } return out; })()`);
    const solo = Math.max(1, ...rep.filter((r) => r.solo).map((r) => r.jump[0]));
    ok(rep.every((r) => !r.nan), `${m.id}: ${rep.length} clips and blends give clean poses`);
    ok(rep.every((r) => r.apart < 0.5), `${m.id}: the lightest level holds the same pose as the full model (${Math.max(...rep.map((r) => r.apart))} deg apart)`);
    for (const r of rep.filter((x) => !x.solo)) ok(r.jump[0] < Math.max(14, solo * 1.25), `${m.id}: '${r.name}' moves smoothly (at most ${r.jump[0].toFixed(1)} deg a frame, ${r.jump[1]} at ${r.jump[2]} s; its clips alone ${solo.toFixed(1)})`);
    if (shots) { for (const [i, b] of m.blends.entries()) for (const t of [0.9, 1.6, 2.6, 4.2]) { await run(`rfv.play(rfv.recipe(${JSON.stringify(b)})), rfv.S.from = null, rfv.S.gear = ${t / 4.2}, rfv.S.t = ${t - 0.3}, rfv.S.levels[0].player.pose(${t - 0.3}, ${t / 4.2}), rfv.S.t = ${t}, rfv.step(0)`); await shot(`${m.id}_${i}_${t}`); }
      await run('document.getElementById("compare").click(), rfv.S.t = 1.5, rfv.step(0)'); await shot(`${m.id}_lods`); await run('document.getElementById("compare").click()'); }
  }
  // by distance: zooming out steps through the levels; a file dropped in opens; wireframe and a phone-sized window
  if (!only) {
    const steps = await run(`(async () => { await rfv.show(rfv.LIST[0]); document.getElementById('auto').click(); const at = []; for (let k = 1.6; k < 16; k *= 1.15) { rfv.camera.position.sub(rfv.orbit.target).setLength(rfv.S.r * k).add(rfv.orbit.target); rfv.step(0); if (at.at(-1) !== rfv.S.lod) at.push(rfv.S.lod); } return at; })()`);
    ok(steps.join() === '0,1,2,3', `by distance: the levels follow the size on screen (${steps.join(', ')})`);
    await shot('distance'); await run(`rfv.setLod(1), rfv.aim(), document.getElementById('wire').click()`); await shot('wire');
    const own = await run(`(async () => { const l = rfv.S.levels[1], dt = new DataTransfer(); dt.items.add(new File([l.buf], 'mine.glb')); dispatchEvent(new DragEvent('drop', { dataTransfer: dt, cancelable: true })); for (let i = 0; i < 80 && rfv.S.model.id !== 'mine'; i++) await new Promise((r) => setTimeout(r, 100)); await new Promise((r) => setTimeout(r, 300)); return [rfv.S.model.id, rfv.S.levels[0].tris === l.tris, rfv.S.recipes.map((r) => r.name).join()]; })()`);
    ok(own[0] === 'mine' && own[1] && /Stand to run/.test(own[2]), `a dropped GLB opens, with its clips and a pace blend (${own[2]})`);
    await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 780, deviceScaleFactor: 2, mobile: true }); await run(`document.getElementById('wire').click(), rfv.show(rfv.LIST.find((m) => m.id === 'fisherman')).then(() => { rfv.draw(); rfv.aim(); rfv.S.t = 1.4; rfv.step(0); })`); await shot('phone');
    ok(await run('document.documentElement.scrollWidth <= innerWidth'), 'a phone-sized window has no sideways scroll');
  }
  ok(!errors.length, `no page errors${errors.length ? ': ' + errors.slice(0, 3).join(' | ').slice(0, 600) : ''}`);
} catch (e) { ok(false, e.message.slice(0, 800)); if (errors.length) console.log(errors.slice(0, 3).join('\n').slice(0, 1500)); }
finally { proc.kill(); await new Promise((r) => { proc.once('exit', r); setTimeout(r, 3000); }); try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch {} }
console.log(bad ? `${bad} FAILED` : 'all ok'); process.exit(bad ? 1 : 0);
