// A deconstruct worker: fits regions and searches region splits on grids shared with the main thread
// (core/deconstruct.js poolFor). Same functions as the main thread, so the answers are the same.
import { parentPort } from 'node:worker_threads';
import { _internal as I } from './deconstruct.js';

let C = null, label = null;
parentPort.on('message', (m) => {
  if (m.type === 'ctx') { C = { G: m.G, occ: new Uint8Array(m.occ) }; label = new Int32Array(m.label); return; }
  if (m.type === 'tris') { C.t = new (m.tType === 'Float32Array' ? Float32Array : Float64Array)(m.t); C.triVox = new Int32Array(m.triVox); return; }
  try {
    const out = m.type === 'fit' ? I.fitJob(C, label, m.job) : I.splitJob(C, label, m.job);
    parentPort.postMessage({ id: m.id, out });
  } catch (e) { parentPort.postMessage({ id: m.id, error: String(e?.stack || e) }); }
});
