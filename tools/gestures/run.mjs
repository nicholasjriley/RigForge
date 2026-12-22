// Gesture library tests: runs tools/gestures/<family>.test.mjs for every family (or the ones named).
//   node tools/gestures/run.mjs            all families
//   node tools/gestures/run.mjs fluids     one family
// Each test file: export default async function (t) { ... t.ok(cond, msg) ... } with helpers below.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { replay, validate } from '../../core/ops.js';
import { Forge } from '../../core/forge.js';
import { worldPose, clipSampler } from '../../core/anim.js';
import { sortBones } from '../../core/skeleton.js';
import { GESTURES } from '../../core/gestures/index.js';
import { glbCheck } from '../glbcheck.mjs';
import * as rigs from './rigs.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const only = process.argv.slice(2).filter((a) => !a.startsWith('-'));

export async function runGestureTests(families = null, log = console.log) {
  let fail = 0, pass = 0;
  const files = fs.readdirSync(here).filter((f) => f.endsWith('.test.mjs')).filter((f) => !families?.length || families.includes(f.replace('.test.mjs', '')));
  for (const f of files) {
    const fam = f.replace('.test.mjs', ''), t0 = Date.now();
    const t = {
      ok: (c, m) => { if (c) pass++; else { fail++; log(`FAIL [${fam}] ${m}`); } },
      err: (fn) => { try { fn(); return ''; } catch (e) { return e.message; } },
      replay, validate, Forge, worldPose, clipSampler, sortBones, GESTURES, glbCheck, rigs,
      // solved world pose of a clip at t on a replayed state
      pose(state, clipName, time) { const bs = sortBones(state.bones), c = state.clips.find((x) => x.name === clipName); return worldPose(bs, clipSampler(c, bs).fn(time)); },
      // GLB playback equals the solve for every clip of these ops
      async glbExact(name, ops) { const fg = new Forge(name, { ops }); const r = await glbCheck(fg); return r.every((g) => g.maxPosErr < 1e-4 && g.maxRotDeg < 0.1) ? '' : JSON.stringify(r.map((g) => [g.clip, g.maxPosErr, g.maxRotDeg, g.worst])); },
    };
    try { await (await import(pathToFileURL(path.join(here, f)).href)).default(t); }
    catch (e) { fail++; log(`FAIL [${fam}] threw: ${e.stack?.split('\n').slice(0, 4).join(' | ')}`); }
    log(`${fam}: ${Date.now() - t0} ms`);
  }
  return { pass, fail };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { pass, fail } = await runGestureTests(only);
  console.log(`${pass} passed, ${fail} failed`);
  if (fail) process.exit(1);
}
