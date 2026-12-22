// Every part pair check would count as a clash, in every clip (check reports only the worst one per clip).
//   node scifi/clashlist.mjs <doc> [clip,clip] [--step 2] [--all]      --all also lists pairs under the 4% / 2 cm3 thresholds
import { openDoc } from '../core/forge.js';
import { worldPose, clipSampler } from '../core/anim.js';
import { resolveBones } from '../core/build.js';
import { clashCtx, boxPairs, pairOverlap, overlap, MECH_LIMITS, clipSamples } from '../core/mech-check.js';

const [doc, list] = process.argv.slice(2).filter((a) => !a.startsWith('--') && !/^\d+$/.test(a));
const all = process.argv.includes('--all'), si = process.argv.indexOf('--step'), step = si > 0 ? Number(process.argv[si + 1]) : 2;
const fg = openDoc(doc), built = await fg.build(), { bones } = resolveBones(fg.state);
const ctx = clashCtx(built, fg.state.overlaps || []);
const id = { q: [0, 0, 0, 1] };
const bindOf = (pr) => { if (pr.bind == null) pr.bind = overlap(pr.A, pr.B, new Map([[pr.A.bone.name, { ...id, p: pr.A.bone.head }], [pr.B.bone.name, { ...id, p: pr.B.bone.head }]])); return pr.bind; };
for (const clip of fg.state.clips) {
  if (list && !list.split(',').includes(clip.name)) continue;
  const { fn, duration } = clipSampler(clip, bones), N = clipSamples(duration), out = new Map();
  for (let i = 0; i <= N; i += step) {
    const t = (duration * i) / N, W = worldPose(bones, fn(t));
    for (const pr of boxPairs(ctx, W)) {
      const v = pairOverlap(pr, W); if (v <= 0) continue;
      const extra = v - bindOf(pr), frac = extra / Math.min(pr.A.vol, pr.B.vol);
      if (!all && !(extra > MECH_LIMITS.clashAbs && frac > MECH_LIMITS.clashFrac)) continue;
      const k = `${pr.A.name} / ${pr.B.name}`, e = out.get(k);
      if (!e || frac > e.frac) out.set(k, { extra, frac, t });
    }
  }
  const rows = [...out].sort((a, b) => b[1].frac - a[1].frac);
  console.log(`-- ${clip.name}: ${rows.length} pairs`);
  for (const [k, e] of rows.slice(0, 40)) console.log(`   ${(e.frac * 100).toFixed(0).padStart(3)}%  ${(e.extra * 1e6).toFixed(0).padStart(6)} cm3  t=${e.t.toFixed(2)}  ${k}`);
}
ctx.done();
process.exit(0);
