// Dec 12 bird joins check (docs/BIRD_WINGS.md): node tools/bird_wingjoin.mjs [doc ...] (no docs = every Gearfall bird)
// node wingjoin.mjs [doc...] [--clips fly,display]  -> per bird and clip: the worst frame's gap between the arm panel
// (the loft arm.L, its grid of section points carried by its bone) and the body surface, in the chest's rest frame.
// gap <= 0: some of the panel is inside the body (joined); > 0: the wing floats off the body by that much (m).
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
const RF = fileURLToPath(new URL('..', import.meta.url)).replace(/[\\/]$/, '').replaceAll('\\', '/');
const { replay } = await import(new URL("../core/ops.js", import.meta.url));
const { prepShape, makeField } = await import(new URL("../core/sdf.js", import.meta.url));
const { clipFrames } = await import(new URL("../core/springs.js", import.meta.url));
const SKIP = /bldg|banyan|baobab|lodge|station|blind|feeder|nestbox|snag|marsh|hide|kopje|weavertree|chabutro|karst|keoladeo|maipo|paddy|church|hedgerow|observatory|rookery|seacliff|birdtable|claylick|crag|fruitfeeder|bluff|bower\.|redgum|swoopgum|banding|_smooth|sociable|oropendola/;
const argv = process.argv.slice(2), ci = argv.indexOf('--clips');
const CLIPS = ci >= 0 ? argv.splice(ci, 2)[1].split(',') : null;
let docs = argv;
if (!docs.length) docs = fs.readdirSync(`${RF}/models`).filter((f) => /^(bn|af|as|au|eu|sa)_.*\.rig\.json$/.test(f) && !SKIP.test(f)).map((f) => f.replace('.rig.json', ''));
const sub = (a, b) => a.map((v, i) => v - b[i]), add = (a, b) => a.map((v, i) => v + b[i]), mul = (a, k) => a.map((v) => v * k), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len = (a) => Math.hypot(...a), norm = (a) => mul(a, 1 / (len(a) || 1)), cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const qrot = (q, v) => { const u = [q[0], q[1], q[2]], s = q[3], t = mul(cross(u, v), 2); return add(add(v, mul(t, s)), cross(u, t)); };
const qinv = (q) => [-q[0], -q[1], -q[2], q[3]];
function loftPts(sh) {
  const y = norm(sub(sh.to, sh.from)); let zp = sub(sh.front, mul(y, dot(sh.front, y))); if (len(zp) < 1e-3) zp = sub([0, 1, 0], mul(y, y[1]));
  const z = norm(zp), x = cross(y, z), L = len(sub(sh.to, sh.from)), out = [];
  for (const [t, w, h, , ox = 0, oz = 0] of sh.sections) for (const s1 of [-1, -0.5, 0, 0.5, 1]) for (const s2 of [-1, 0, 1]) out.push(add(add(add(sh.from, mul(y, t * L)), mul(x, ox + w * s1 * 0.95)), mul(z, oz + h * s2 * 0.9)));
  return out;
}
export function wingGaps(doc, clips = CLIPS) {
  const d = JSON.parse(fs.readFileSync(`${RF}/models/${doc}.rig.json`, 'utf8'));
  const st = replay(d.ops).state, bones = st.bones, by = new Map(bones.map((b) => [b.name, b]));
  const body = st.shapes.filter((x) => (x.group || 'body') === 'body' && x.mode !== 'paint');
  const fb = makeField(body.map((x) => prepShape({ ...x, mode: x.mode || 'add', rgb: [1, 1, 1] })));
  const arm = st.shapes.find((x) => x.id === 'arm.L' && x.kind === 'loft');
  if (!arm) return { doc, note: 'no arm.L loft' };
  const pts = loftPts(arm), ab = by.get(arm.bone), chest = by.get('chest'), w1 = by.get('wing_1.L');
  // the root: hull solids wroot.L, wroot.L2 ... (8 corners: [ai, ai_down, edge_top, edge_down] x 2 stations); sample
  // their insides, distance to the nearest sample (minus half the panel thickness) stands in for the root's SDF
  const hulls = d.ops.filter((o) => o.op === 'add_solid' && /^wroot\.L\d*$/.test(o.name));
  const th = Math.max(...arm.sections.map((q) => q[2]));
  const samp = [];
  const lerp = (p, q, t) => p.map((v, i) => v + (q[i] - v) * t);
  for (const h of hulls) { const P = h.points; for (let i = 0; i <= 8; i++) for (let j = 0; j <= 8; j++) for (const k of [0, 0.5, 1]) { const u = i / 8, v = j / 8; const top = lerp(lerp(P[0], P[2], u), lerp(P[4], P[6], u), v), bot = lerp(lerp(P[1], P[3], u), lerp(P[5], P[7], u), v); samp.push(lerp(top, bot, k)); } }
  const fr = hulls.length ? (q) => Math.sqrt(Math.min(...samp.map((x) => (x[0] - q[0]) ** 2 + (x[1] - q[1]) ** 2 + (x[2] - q[2]) ** 2))) - th : null;
  const rootPts = hulls.flatMap((h) => [h.points[0], h.points[4]]);
  // the root rides wing_1, or its own leaf wing_root (shrunk at rest, scaled up in flight): map through that bone
  const rbn = hulls[0]?.bone ?? 'wing_1.L', rbone = by.get(rbn) ?? w1;
  const res = { doc, rest: Math.min(...pts.map((p) => fb(p))), root: !!fr, clips: {} };
  for (const c of st.clips) {
    if (clips ? !clips.includes(c.name) : !/fly|flap|display|beat|soar|take|land|spread|dance/.test(c.name)) continue;
    const { times, worlds } = clipFrames(bones, c);
    let worst = -1e9, at = 0;
    worlds.forEach((W, f) => {
      const wa = W.get(ab.name), wc = W.get('chest');
      let m = 1e9, link = 1e9, rb = 1e9;
      const w1w = W.get('wing_1.L'), rw = W.get(rbone.name), rs = rw.s || [1, 1, 1];
      const toRoot = (pw) => { const l = qrot(qinv(rw.q), sub(pw, rw.p)); return add(rbone.head, [l[0] / rs[0], l[1] / rs[1], l[2] / rs[2]]); };
      const fromRoot = (p) => { const d0 = sub(p, rbone.head); return add(rw.p, qrot(rw.q, [d0[0] * rs[0], d0[1] * rs[1], d0[2] * rs[2]])); };
      for (const p of pts) {
        let d0 = sub(p, ab.head); if (wa.s) d0 = [d0[0] * wa.s[0], d0[1] * wa.s[1], d0[2] * wa.s[2]];
        const pw = add(wa.p, qrot(wa.q, d0));                 // posed world point
        const pr = add(chest.head, qrot(qinv(wc.q), sub(pw, wc.p)));  // back into the chest's rest frame
        m = Math.min(m, fb(pr));
        if (fr) { const q_ = toRoot(pw); link = Math.min(link, (fr(q_) + th) * Math.min(...rs) - th); } // (distance in the root's frame, back to metres)
      }
      if (fr) for (const p of rootPts) { const pw = fromRoot(p); rb = Math.min(rb, fb(add(chest.head, qrot(qinv(wc.q), sub(pw, wc.p))))); }
      if (process.env.WJ_DEBUG && f % 10 === 0) console.log('   f', f, 'arm', m.toFixed(3), 'link', link.toFixed(3), 'rootBody', rb.toFixed(3));
      if (fr && link < 0.01 && rb < 0) m = Math.min(m, Math.max(link, rb));
      if (m > worst) { worst = m; at = times[f]; }
    });
    res.clips[c.name] = { gap: worst, t: at };
  }
  return res;
}
if (import.meta.url.endsWith(process.argv[1].replaceAll('\\', '/').split('/').pop())) {
  for (const doc of docs) {
    const r = wingGaps(doc);
    if (r.note) { console.log(doc.padEnd(15), r.note); continue; }
    console.log(doc.padEnd(15), r.root ? 'ROOT' : '    ', 'rest', r.rest.toFixed(3), Object.entries(r.clips).map(([k, v]) => `${k} ${v.gap.toFixed(3)}@${v.t.toFixed(2)}`).join('  '));
  }
}
