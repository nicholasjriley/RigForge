// Dec 12 bird joins check (docs/BIRD_WINGS.md): node tools/bird_legjoin.mjs [doc ...] (no docs = every Gearfall bird)
// node legjoin.mjs [doc...]  -> per bird: gap between body and leg flesh along hip->knee->heel, leg radius at the
// body exit, as a fraction of the body half-width (bw) at the hips
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
const RF = fileURLToPath(new URL('..', import.meta.url)).replace(/[\\/]$/, '').replaceAll('\\', '/');
const { replay } = await import(new URL("../core/ops.js", import.meta.url));
const { prepShape, makeField } = await import(new URL("../core/sdf.js", import.meta.url));
const SKIP = /bldg|banyan|baobab|lodge|station|blind|feeder|nestbox|snag|marsh|hide|kopje|weavertree|chabutro|karst|keoladeo|maipo|paddy|church|hedgerow|observatory|rookery|seacliff|birdtable|claylick|crag|fruitfeeder|bluff|bower\.|redgum|swoopgum|banding|_smooth/;
let docs = process.argv.slice(2);
if (!docs.length) docs = fs.readdirSync(`${RF}/models`).filter((f) => /^(bn|af|as|au|eu|sa)_.*\.rig\.json$/.test(f) && !SKIP.test(f)).map((f) => f.replace('.rig.json', ''));
const sub = (a, b) => a.map((v, i) => v - b[i]), add = (a, b) => a.map((v, i) => v + b[i]), mul = (a, k) => a.map((v) => v * k), len = (a) => Math.hypot(...a);
const field = (shapes) => shapes.length ? makeField(shapes.map((x) => prepShape({ ...x, mode: x.mode || 'add', rgb: [1, 1, 1] }))) : () => 1e9;
const rows = [];
for (const doc of docs) {
  const d = JSON.parse(fs.readFileSync(`${RF}/models/${doc}.rig.json`, 'utf8'));
  const st = replay(d.ops).state, by = new Map(st.bones.map((b) => [b.name, b]));
  const real = st.shapes.filter((x) => x.mode !== 'paint');
  const grp = (x) => x.group || 'body';
  const fb = field(real.filter((x) => grp(x) === 'body'));
  const legG = (g) => /^(tibia|legs|haunch)(\.[LR])?$/.test(g);
  const fl = field(real.filter((x) => legG(grp(x))));
  const up = by.get('upperLeg.L'), lo = by.get('lowerLeg.L');
  if (!up || !lo) { rows.push([doc, 'no leg bones']); continue; }
  const pts = [up.head, up.tail, lo.tail];
  const segs = [[pts[0], pts[1]], [pts[1], pts[2]]];
  const samples = []; let s = 0;
  for (const [a, b] of segs) { const L = len(sub(b, a)), n = Math.max(2, Math.ceil(L / 0.004)); for (let i = 0; i < n; i++) { const p = add(a, mul(sub(b, a), i / n)); samples.push({ p, s: s + (L * i) / n }); } s += L; }
  // first sample outside the body (after starting inside), the uncovered stretch after it, leg radius at the exit
  let i0 = samples.findIndex((q) => fb(q.p) > 0);
  let gap = 0, exitR = null, exitY = null, fromBody = null;
  if (i0 < 0) { rows.push([doc, 'leg line never leaves the body']); continue; }
  fromBody = samples[i0].s;
  exitY = samples[i0].p[1];
  let j = i0; while (j < samples.length && fl(samples[j].p) > 0 && fb(samples[j].p) > 0) j++;
  gap = j < samples.length ? samples[j].s - samples[i0].s : Infinity;
  // the leg radius a little below the body exit (where it shows): -SDF at the axis ~ radius
  const k = Math.min(samples.length - 1, j + 10);
  exitR = -fl(samples[k].p);
  // body half width at hip height
  const H = up.head; let bw = 0; for (let x = 0; x < 3; x += 0.002) { if (fb([x, H[1], H[2]]) > 0) { bw = x; break; } }
  const tibia = real.find((x) => x.id === 'tibia.L'), thigh = real.find((x) => x.id === 'thigh.L');
  rows.push([doc, gap === Infinity ? 'NONE' : gap.toFixed(3), exitR.toFixed(3), bw.toFixed(3), (exitR / bw).toFixed(2), thigh ? 'thigh' : '-', (len(sub(lo.tail, lo.head)) / bw).toFixed(1)]);
}
console.log(['doc', 'gap(m)', 'legR', 'bodyHalfW', 'legR/bw', 'drumstick', 'shin/bw'].join('\t'));
for (const r of rows) console.log(r.join('\t'));
