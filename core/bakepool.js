// Worker threads for the texture bakes (core/bake.js, core/normals.js). A bake is cut into tasks (bands of image rows,
// runs of vertices, whole PNGs); the main thread and the workers take the next task from one shared counter, and write
// into shared memory. Each task gives the same bytes whoever runs it, so the files are the same with any thread count.
// The main thread waits without returning to the event loop, so the bakes stay plain synchronous functions. It does
// its own share of the tasks, so workers that are still starting cost nothing. If the pool fails in any way (no memory
// for a thread, something that can't be sent, a thread that dies), the bake runs again on the main thread alone.
//   RF_THREADS=n   helper threads (0 = off; default: up to 4, by processors and free memory)
//   RF_THREADS_STRICT=1   a pool failure throws instead of falling back (tests)
import os from 'node:os';
import { Worker, MessageChannel, receiveMessageOnPort } from 'node:worker_threads';

export const NEXT = 0, DONE = 1, STOP = 2; // the counters of one job
const IDLE_MS = 60000, STALL_MS = 30000, MAX = 4;
let pool = null, off = false, seq = 0, timer = null;
export const poolInfo = { jobs: 0, helped: 0, fallbacks: 0, lastError: null }; // helped: tasks done by workers

class PoolError extends Error {}

function wanted() {
  const e = process.env.RF_THREADS;
  if (e != null && e !== '') return Math.max(0, Math.min(64, Math.floor(+e) || 0));
  // (a worker takes about 60-100 MB: leave the machine some memory, and a processor or two)
  return Math.max(0, Math.min(MAX, (os.availableParallelism?.() ?? os.cpus().length) - 2, Math.floor((os.freemem() - 0.8e9) / 0.12e9)));
}
export function stopPool() { drop(); off = false; } // (tests)
function drop() {
  if (timer) clearTimeout(timer);
  timer = null;
  const p = pool; pool = null;
  if (p) for (const h of p) { h.port.close(); h.worker.terminate(); }
}
// Start the workers now (they take a few tenths of a second to load) so they are ready when the bake begins.
export function warmPool() {
  if (off || pool) return pool;
  const n = wanted();
  if (!n) return null;
  try {
    pool = Array.from({ length: n }, () => {
      const { port1, port2 } = new MessageChannel();
      const worker = new Worker(new URL('./bake-worker.js', import.meta.url), { workerData: { port: port2 }, transferList: [port2] });
      worker.unref(); port1.unref(); // never keep the process alive
      const gone = () => { if (pool?.some((h) => h.worker === worker)) drop(); };
      worker.on('error', (e) => { poolInfo.lastError = String(e?.message || e); gone(); }); worker.on('exit', gone);
      return { worker, port: port1 };
    });
  } catch (e) { poolInfo.lastError = String(e?.message || e); off = true; drop(); }
  return pool;
}

// fn(run): the bake. run(kernel, data, n, local) does tasks 0..n-1 and returns their results in order: local(i) here,
// KERNELS[kernel](data())(i) in a worker. run is null when there are no threads: do the work in one go.
export function withThreads(fn) {
  if (off || !warmPool()) return fn(null);
  clearTimeout(timer);
  try { return fn(run); } catch (e) {
    if (!(e instanceof PoolError)) throw e;
    poolInfo.fallbacks++; poolInfo.lastError = e.message;
    if (process.env.RF_THREADS_STRICT) throw e;
    return fn(null);
  } finally { if (pool) { timer = setTimeout(drop, IDLE_MS); timer.unref(); } }
}

function run(kernel, data, n, local) {
  const id = ++seq, buf = new SharedArrayBuffer(12), ctl = new Int32Array(buf), out = new Array(n), P = pool;
  if (!P) throw new PoolError('the bake threads are gone');
  poolInfo.jobs++;
  try { const m = { id, kernel, n, ctl: buf, data: data() }; for (const h of P) h.worker.postMessage(m); } catch (e) { Atomics.store(ctl, STOP, 1); throw new PoolError(`could not send '${kernel}' to a thread: ${e.message}`); }
  let error = null;
  const drain = () => {
    for (const h of P) for (let r; (r = receiveMessageOnPort(h.port));) {
      const m = r.message; if (m.id !== id) continue; // (left over from a job that failed)
      if (m.error) error = m.error; else { out[m.i] = m.out; poolInfo.helped++; }
    }
  };
  try {
    for (let i; !Atomics.load(ctl, STOP) && (i = Atomics.add(ctl, NEXT, 1)) < n;) { out[i] = local(i); Atomics.add(ctl, DONE, 1); }
  } catch (e) { Atomics.store(ctl, STOP, 1); throw e; }
  for (;;) {
    const d = Atomics.load(ctl, DONE);
    drain();
    if (error || Atomics.load(ctl, STOP)) { drain(); throw new PoolError(`'${kernel}' failed in a thread: ${error || 'stopped'}`); }
    if (d >= n) return out;
    if (Atomics.wait(ctl, DONE, d, STALL_MS) === 'timed-out') { off = true; drop(); throw new PoolError(`'${kernel}': no thread answered for ${STALL_MS / 1000} s`); }
  }
}

// ---- shared memory
export function shared(a) { // a typed array, copied into memory every thread sees (as is when it is there already)
  if (a.buffer instanceof SharedArrayBuffer) return a;
  const b = new a.constructor(new SharedArrayBuffer(a.byteLength)); b.set(a); return b;
}
export const alloc = (T, n, run) => (run ? new T(new SharedArrayBuffer(n * T.BYTES_PER_ELEMENT)) : new T(n));
export function pick(parts, keys) { // only the arrays a kernel reads
  return parts.map((p) => { const o = {}; for (const k of keys) if (p[k] != null) o[k] = ArrayBuffer.isView(p[k]) ? shared(p[k]) : p[k]; return o; });
}
export const sharedTex = (t) => (t ? { ...t, img: { w: t.img.w, h: t.img.h, mean: t.img.mean, rgb: shared(t.img.rgb) } } : null); // an image texture (core/textures.js)
export function bands(S, run) { // image rows -> [y0, y1) per task
  if (!run) return [[0, S]];
  const h = Math.max(8, Math.ceil(S / 48)), out = [];
  for (let y = 0; y < S; y += h) out.push([y, Math.min(S, y + h)]);
  return out;
}

// ---- dilation: grow the filled texels outward `steps` times. A new texel's value comes only from neighbours that
// were filled before the step, so the order within a step doesn't matter, and a band is right if it starts from
// `steps` extra rows on each side. fill(o, nb, n): set texel o from its n filled neighbours nb (order: +x -x +y -y).
export function dilateRows(filled, S, rows, steps, fill) {
  const nb = new Int32Array(4), mark = new Uint8Array(S * rows);
  let edge = [];
  const look = (o) => { // an empty texel with a filled neighbour?
    if (filled[o] || mark[o]) return;
    const x = o % S;
    if ((x + 1 < S && filled[o + 1]) || (x > 0 && filled[o - 1]) || (o + S < filled.length && filled[o + S]) || (o >= S && filled[o - S])) { mark[o] = 1; edge.push(o); }
  };
  if (steps > 0) for (let o = 0; o < filled.length; o++) look(o);
  for (let it = 0; it < steps && edge.length; it++) {
    const now = edge; edge = [];
    for (const o of now) {
      const x = o % S; let n = 0;
      if (x + 1 < S && filled[o + 1]) nb[n++] = o + 1;
      if (x > 0 && filled[o - 1]) nb[n++] = o - 1;
      if (o + S < filled.length && filled[o + S]) nb[n++] = o + S;
      if (o >= S && filled[o - S]) nb[n++] = o - S;
      fill(o, nb, n);
    }
    for (const o of now) filled[o] = 1;
    if (it + 1 < steps) for (const o of now) { const x = o % S; if (x + 1 < S) look(o + 1); if (x > 0) look(o - 1); if (o + S < filled.length) look(o + S); if (o >= S) look(o - S); }
  }
}
export function toBytes(src, from, dst, at, n) { for (let i = 0; i < n; i++) dst[at + i] = Math.max(0, Math.min(255, Math.round(src[from + i] * 255))); }
