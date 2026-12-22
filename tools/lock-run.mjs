// Run one heavy command at a time on a shared machine: `node tools/lock-run.mjs <command> [args...]`.
// Waits for out/.heavy.lock (a directory, made atomically), runs the command with inherited stdio, removes the lock.
// A lock older than 90 minutes is taken as stale. Sessions and agents that build or test in the same checkout use
// this so two model builds never hold memory at once.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), lock = path.join(root, 'out', '.heavy.lock');
fs.mkdirSync(path.join(root, 'out'), { recursive: true });
const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const t0 = Date.now();
for (;;) {
  try { fs.mkdirSync(lock); break; } catch (e) {
    if (e.code !== 'EEXIST') throw e;
    try { if (Date.now() - fs.statSync(lock).mtimeMs > 90 * 60e3) { fs.rmdirSync(lock); continue; } } catch { continue; }
    sleep(2000);
  }
}
if (Date.now() - t0 > 3000) console.error(`(waited ${Math.round((Date.now() - t0) / 1000)} s for the build lock)`);
const [cmd, ...args] = process.argv.slice(2);
let code = 1;
try { const r = spawnSync(cmd, args, { stdio: 'inherit', cwd: process.cwd(), shell: process.platform === 'win32' && !/\.exe$/i.test(cmd) && cmd !== process.execPath }); code = r.status ?? 1; }
finally { try { fs.rmdirSync(lock); } catch {} }
process.exit(code);
