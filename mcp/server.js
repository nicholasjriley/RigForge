#!/usr/bin/env node
// Rig Forge MCP server (stdio, newline-delimited JSON-RPC 2.0). No SDK dependency.
// This file is only the stable front: the tools run in a worker (mcp/host.js) that is re-forked when rig-forge's
// code changes (core/, mcp/, server.js), so a session's tools always run the code on disk. Keep this file small:
// it is the one part that can't reload itself (changing it still needs a session restart).
// The worker also serves the live viewer (its own port: 8480 if free, else any free port; see the info tool).
import { fork } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const HOST = path.join(HERE, 'host.js');
const WATCH = [path.join(ROOT, 'core'), HERE, path.join(ROOT, 'server.js')];
// Hot reload is for working ON rig-forge (a git checkout). An installed copy's code never changes under it, so it
// skips the watchers (same rule as core/paths.js DEV; RF_DEV=1|0 forces it).
const DEV = process.env.RF_DEV != null ? process.env.RF_DEV === '1'
  : fs.existsSync(path.join(ROOT, '.git')) && !ROOT.split(path.sep).includes('node_modules');
const VERSION = (() => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version; } catch { return '0'; } })();

const out = (msg) => process.stdout.write(JSON.stringify(msg) + '\n');
const log = (s) => process.stderr.write(`[rig-forge] ${s}\n`);

// ---------- worker lifecycle ----------
let child = null, starting = null, stale = false, inflight = 0, seq = 0;
let reloads = 0, loadedAt = null, workerPid = null, viewerPort = null, lastError = null, toolsJson = null, models = null;
let changed = [];
const pending = new Map();
let errTail = '';

function start() {
  starting ||= new Promise((ok, bad) => {
    stale = false; changed = []; errTail = ''; loadedPrint = fingerprint();
    const env = { ...process.env, ...(viewerPort ? { RF_VIEWER_PORT: String(viewerPort) } : {}) };
    const c = fork(HOST, [], { env, stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
    // The worker's stdout must never reach ours (it would corrupt JSON-RPC): forward both streams to stderr.
    c.stdout.on('data', (d) => process.stderr.write(d));
    c.stderr.on('data', (d) => { process.stderr.write(d); errTail = (errTail + d).slice(-3000); });
    let ready = false;
    c.on('message', (m) => {
      if (m?.kind === 'ready') { ready = true; child = c; workerPid = m.pid; loadedAt = new Date().toISOString(); lastError = null; ok(c); return; }
      if (m?.kind === 'port') { viewerPort = m.port; return; }
      const p = m?.id != null && pending.get(m.id);
      if (!p) return;
      pending.delete(m.id);
      if (m.error != null) p.bad(new Error(m.error)); else p.ok(m.result);
    });
    c.on('exit', (code, sig) => {
      if (child === c) child = null;
      const why = `rig-forge worker exited (${sig || code})${errTail ? `:\n${errTail.trim().split('\n').slice(-12).join('\n')}` : ''}`;
      for (const [id, p] of pending) { pending.delete(id); p.bad(new Error(why)); }
      if (!ready) { lastError = why; bad(new Error(`rig-forge code failed to load (fix it and call again; nothing else changed):\n${errTail.trim().split('\n').slice(-15).join('\n') || why}`)); }
    });
  }).finally(() => { starting = null; });
  return starting;
}

function stop() {
  const c = child;
  if (!c) return Promise.resolve();
  child = null;
  return new Promise((ok) => { c.once('exit', () => ok()); c.kill(); setTimeout(ok, 3000); });
}

async function worker() {
  if (stale && child && fingerprint() === loadedPrint) { stale = false; changed = []; } // an event with no real edit
  if (stale && inflight === 0 && child) { reloads++; log(`code changed (${changed.slice(0, 4).join(', ')}): reloading worker`); await stop(); }
  if (!child) await start();
  return child;
}

async function ask(kind, payload = {}) {
  const c = await worker();
  inflight++;
  try {
    return await new Promise((ok, bad) => { const id = ++seq; pending.set(id, { ok, bad }); c.send({ id, kind, ...payload }); });
  } finally { inflight--; }
}

async function tools() {
  const r = await ask('list');
  models = r.models;
  const list = [...r.tools, INFO];
  const j = JSON.stringify(list);
  if (toolsJson && j !== toolsJson) out({ jsonrpc: '2.0', method: 'notifications/tools/list_changed' });
  toolsJson = j;
  return list;
}

// ---------- hot reload: any code change marks the worker stale; it is replaced before the next request ----------
// Watch events alone over-trigger on Windows (a virus scan or an attribute touch fires 'change' with no edit), so a
// stale mark is confirmed against a fingerprint (mtime + size of every watched file) taken when the worker loaded.
function fingerprint() {
  if (!DEV) return '';
  const parts = [];
  const add = (f) => { try { const s = fs.statSync(f); parts.push(`${path.relative(ROOT, f)}:${s.mtimeMs}:${s.size}`); } catch {} };
  for (const dir of WATCH) {
    let st; try { st = fs.statSync(dir); } catch { continue; }
    if (!st.isDirectory()) { add(dir); continue; }
    for (const f of fs.readdirSync(dir, { recursive: true })) if (/\.(m?js|json)$/.test(f) && !(dir === HERE && f === 'server.js')) add(path.join(dir, f));
  }
  return parts.sort().join('|');
}
let loadedPrint = null;
if (DEV) for (const dir of WATCH) {
  try {
    fs.watch(dir, { recursive: fs.statSync(dir).isDirectory() }, (ev, f) => {
      const name = f ? String(f) : path.basename(dir);
      if (!/\.(m?js|json)$/.test(name) || name === 'server.js' && dir === HERE) return; // this front can't reload itself
      if (!changed.includes(name)) changed.push(name);
      stale = true;
    });
  } catch (e) { log(`can't watch ${dir}: ${e.message}`); }
}

const INFO = { name: 'info', description: 'Which rig-forge code these tools run (worker pid, when it loaded, reloads so far, pending code changes), the live viewer URL and the models folder.',
  inputSchema: { type: 'object', properties: {} } };
function info() {
  return { content: [{ type: 'text', text: JSON.stringify({
    version: VERSION, hotReload: DEV, worker: workerPid, loadedAt, reloads, staleBy: stale ? changed : [], reloadsOnNextCall: stale,
    viewer: viewerPort ? `http://localhost:${viewerPort}/` : null, models, lastLoadError: lastError,
  }, null, 1) }] };
}

// ---------- JSON-RPC over stdio ----------
async function handle(msg) {
  const { id, method, params } = msg;
  const reply = (result) => id !== undefined && out({ jsonrpc: '2.0', id, result });
  const fail = (code, message) => id !== undefined && out({ jsonrpc: '2.0', id, error: { code, message } });
  try {
    if (method === 'initialize') {
      worker().catch((e) => log(e.message)); // start the worker (and its viewer) early
      // lessons from self-test runs, so a session hears of new tools without asking (mcp/learned.js)
      let news = '';
      try { news = (await import('./learned.js')).learnedHeadline(process.env.RF_PROFILE === 'lite' ? 'lite' : 'full'); } catch (e) { log(e.message); }
      return reply({ protocolVersion: params?.protocolVersion || '2025-06-18', capabilities: { tools: { listChanged: true } }, serverInfo: { name: 'rig-forge', version: VERSION }, instructions: 'Call the guide tool first. Build skeleton -> flesh -> render -> check -> export_glb. When Rig Forge gets in your way (a bug, a missing op, a misleading error), note it with the feedback tool and carry on.' + news });
    }
    if (method === 'ping') return reply({});
    if (method === 'tools/list') return reply({ tools: await tools() });
    if (method === 'tools/call') {
      try {
        if (params.name === 'info') { if (stale) await worker(); else if (!child) await worker().catch(() => {}); return reply(info()); }
        const wasStale = stale;
        const r = await ask('call', { name: params.name, args: params.arguments || {} });
        if (wasStale) tools().catch(() => {}); // the op list may have changed: tell the client
        return reply(r);
      } catch (e) { return reply({ isError: true, content: [{ type: 'text', text: `Error: ${e.message}` }] }); }
    }
    if (method?.startsWith('notifications/')) return;
    fail(-32601, `method not found: ${method}`);
  } catch (e) { fail(-32603, e.message); }
}

let buf = '';
const open = new Set(); // requests still being answered: a client that closes stdin right after asking still gets its replies
process.stdin.setEncoding('utf8');
process.stdin.on('data', (d) => {
  buf += d;
  let i;
  while ((i = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
    if (!line) continue;
    let msg; try { msg = JSON.parse(line); } catch { out({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'parse error' } }); continue; }
    const h = handle(msg); open.add(h); h.finally(() => open.delete(h));
  }
});
process.stdin.on('end', () => { Promise.allSettled([...open]).then(stop).finally(() => process.exit(0)); });
