// Measure birds' necks and beaks (core/neckbeak.js) on GLBs: bind pose + every clip.
//   node tools/neckbeak.mjs a.glb [b.glb ...] [--frames=6] [--json=out.json] [--clips=walk,peck] [--profile]
// A models/ doc name instead of a path builds that doc's GLB first.
// Prints one line per model: neck lump / blob / kink (bind and worst pose), beak yaw / lateral / gap / smear, verdict
// (PASS / FAIL; ~code = a warning: a one-sided blob, or a neck test in a clip pose: look at it in tools/neckbeak-sheet.html).
import fs from 'node:fs';
import path from 'node:path';
import { measureNeckBeakGlb } from '../core/neckbeak.js';

const args = process.argv.slice(2), opt = (k, d) => { const a = args.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const files = args.filter((a) => !a.startsWith('--'));
const frames = +opt('frames', 6), clips = opt('clips', null)?.split(','), jsonOut = opt('json', null);
const all = {};
const f3 = (x) => (x == null ? '   -  ' : (x >= 0 ? ' ' : '') + x.toFixed(3));
console.log('model'.padEnd(22), 'nk lump  blob  kink | worst lump  blob  kink | yaw   lat   gap  smear | verdict');
for (const f of files) {
  let bytes, name = path.basename(f).replace(/\.glb(\.bak)?$/, '');
  if (fs.existsSync(f)) bytes = fs.readFileSync(f);
  else { const { openDoc } = await import('../core/forge.js'); bytes = await openDoc(f).glb(); name = f; }
  const t0 = Date.now();
  let r;
  try { r = await measureNeckBeakGlb(bytes, { frames, clips }); } catch (e) { console.log(name.padEnd(22), 'ERROR', e.message); continue; }
  if (r.error) { console.log(name.padEnd(22), r.error); continue; }
  const b = r.bind, w = r.worst;
  console.log(name.padEnd(22), String(r.neckBones).padStart(2), f3(b.neck?.lump), f3(b.neck?.blob), f3(b.neck?.offset), '|', '   ', f3(w.lump), f3(w.blob), f3(w.offset), '|',
    f3(b.beak?.yaw), f3(b.beak?.lateral), f3(b.beak?.gap), f3(r.rows.reduce((m, x) => Math.max(m, x.beak?.smear || 0), 0)), '|',
    (r.ok ? 'PASS' : 'FAIL') + (r.fails.length ? ' ' : '') + r.fails.map((x) => `${x.severity === 'warn' ? '~' : ''}${x.code}(${x.value?.s ?? ''}${typeof x.value === 'number' ? x.value : ''} @${x.at}${x.where != null ? ' s=' + (x.where.s ?? x.where) : ''} x${x.count})`).join(' '), `${Date.now() - t0}ms`);
  if (args.includes('--profile')) console.log('  profile', b.profile.map((p) => `${p.s.toFixed(2)}:${p.r}${p.in ? '' : '!'}`).join(' '));
  delete r.rows; all[name] = r;
}
if (jsonOut) fs.writeFileSync(jsonOut, JSON.stringify(all, null, 1));
