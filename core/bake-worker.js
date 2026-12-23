// A bake worker (core/bakepool.js): takes tasks of a job until none are left. Same functions as the main thread, so
// the same bytes.
import { workerData, parentPort } from 'node:worker_threads';
import { NEXT, DONE, STOP } from './bakepool.js';
import { KERNELS as colour } from './bake.js';
import { KERNELS as normal } from './normals.js';

const KERNELS = { ...colour, ...normal }, { port } = workerData;
parentPort.on('message', (m) => {
  const ctl = new Int32Array(m.ctl);
  let task = null;
  for (let i; !Atomics.load(ctl, STOP) && (i = Atomics.add(ctl, NEXT, 1)) < m.n;) {
    try { task ||= KERNELS[m.kernel](m.data); port.postMessage({ id: m.id, i, out: task(i) }); }
    catch (e) { port.postMessage({ id: m.id, error: String(e?.stack || e) }); Atomics.store(ctl, STOP, 1); }
    Atomics.add(ctl, DONE, 1); Atomics.notify(ctl, DONE);
  }
});
