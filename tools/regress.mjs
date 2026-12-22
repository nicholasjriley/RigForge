// Regression snapshots of built docs: does a change to core/ alter models that already exist?
//   node tools/regress.mjs snapshot <dir with *.rig.json> <snapshot.json> [--only=a,b]
//   node tools/regress.mjs compare <before.json> <after.json>
// snapshot builds + checks + exports each doc in its OWN child process (one at a time, so peak memory is one model)
// and records score, problems, and per part: triangles, vertices and a hash of positions, indices and colours.
// compare prints one line per doc: same / what changed (score, tris per part, geometry hash, problems gained or lost).
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const [cmd, a, b] = process.argv.slice(2);
const hashOf = (...arrs) => { const h = createHash('sha1'); for (const x of arrs) if (x) h.update(Buffer.from(x.buffer, x.byteOffset, x.byteLength)); return h.digest('hex').slice(0, 10); };
const q = (f) => { const o = new Int32Array(f.length); for (let i = 0; i < f.length; i++) o[i] = Math.round(f[i] * 1e5); return o; };

if (cmd === 'one') {
  const { Forge } = await import('../core/forge.js');
  const doc = JSON.parse(fs.readFileSync(a, 'utf8'));
  const name = doc.name || path.basename(a).replace(/\.rig\.json$/, '');
  const t0 = Date.now(), fg = new Forge(name, doc), built = await fg.build(), t1 = Date.now();
  const rep = await fg.check({ flex: true }), t2 = Date.now();
  const glb = await fg.glb();
  const parts = {};
  for (const p of built.parts) parts[p.name] = { tris: p.indices.length / 3, verts: p.positions.length / 3, geo: hashOf(q(p.positions), p.indices), col: hashOf(q(p.colors)) };
  process.stdout.write('\n@@' + JSON.stringify({ name, score: rep.score, tris: built.stats.tris, bones: built.stats.bones, clips: fg.state.clips.length, glb: glb.byteLength, glbHash: createHash('sha1').update(glb).digest('hex').slice(0, 10),
    build_ms: t1 - t0, check_ms: t2 - t1, rss_mb: Math.round(process.memoryUsage().rss / 1e6), parts, problems: rep.problems.map((p) => ({ s: p.severity, code: p.code, msg: p.msg, ...(p.cost != null ? { cost: p.cost } : {}) })), ...(rep.contract ? { contract: rep.contract.lines?.filter((l) => !l.pass).map((l) => l.name) } : {}) }) + '\n');
  process.exit(0);
} else if (cmd === 'snapshot') {
  const only = process.argv.find((x) => x.startsWith('--only='))?.slice(7).split(',');
  const files = fs.readdirSync(a).filter((f) => f.endsWith('.rig.json') && (!only || only.includes(f.replace('.rig.json', '')))).sort();
  const out = fs.existsSync(b) && process.argv.includes('--resume') ? JSON.parse(fs.readFileSync(b, 'utf8')) : {};
  for (const f of files) {
    const n = f.replace('.rig.json', '');
    if (out[n] && !out[n].error) continue;
    const t = Date.now();
    try {
      const s = execFileSync(process.execPath, ['--max-old-space-size=3072', fileURLToPath(import.meta.url), 'one', path.join(a, f)], { maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'pipe'] }).toString();
      out[n] = JSON.parse(s.slice(s.lastIndexOf('\n@@') + 3));
      console.log(`${n}: score ${out[n].score}, ${out[n].tris} tris, ${out[n].problems.length} problems, ${((Date.now() - t) / 1000).toFixed(1)} s, ${out[n].rss_mb} MB`);
    } catch (e) { out[n] = { error: String(e.stderr || e.message).split('\n').filter(Boolean).slice(-3).join(' | ').slice(0, 500) }; console.log(`${n}: ERROR ${out[n].error}`); }
    fs.writeFileSync(b, JSON.stringify(out, null, 1));
  }
} else if (cmd === 'compare') {
  const A = JSON.parse(fs.readFileSync(a, 'utf8')), B = JSON.parse(fs.readFileSync(b, 'utf8'));
  let same = 0, diff = 0;
  const key = (p) => `${p.s} ${p.code}: ${p.msg}`;
  if (process.argv.includes('--brief')) {
    // one line per doc: score before -> after, whether any part's geometry or colour hash changed, the problem codes
    // gained (+) and lost (-), and whether the score change is exactly the cost of those problems (warn 6, info 1)
    const cost = (p) => p.cost ?? (p.s === 'error' ? 30 : p.s === 'warn' ? 6 : 1);
    let geoSame = 0, explained = 0, n = 0;
    for (const d of Object.keys(A).sort()) {
      const x = A[d], y = B[d];
      if (!y || x.error || y.error) { console.log(`${d}: ${!y ? 'missing' : x.error || y.error}`); continue; }
      n++;
      const geo = Object.keys({ ...x.parts, ...y.parts }).filter((p) => x.parts[p]?.geo !== y.parts[p]?.geo || x.parts[p]?.col !== y.parts[p]?.col);
      const pa = new Set(x.problems.map(key)), pb = new Set(y.problems.map(key));
      const gained = y.problems.filter((p) => !pa.has(key(p))), lost = x.problems.filter((p) => !pb.has(key(p)));
      const want = Math.max(0, 100 - y.problems.reduce((a, p) => a + cost(p), 0)), ok = y.score === want && x.score - y.score === gained.reduce((a, p) => a + cost(p), 0) - lost.reduce((a, p) => a + cost(p), 0);
      if (!geo.length) geoSame++; if (ok) explained++;
      const cnt = (l) => Object.entries(l.reduce((m, p) => { m[p.code] = (m[p.code] || 0) + 1; return m; }, {})).map(([c, k]) => (k > 1 ? `${c} x${k}` : c)).join(', ');
      console.log(`${d.padEnd(16)} score ${String(x.score).padStart(3)} -> ${String(y.score).padStart(3)}  geometry ${geo.length ? `DIFFERS (${geo.slice(0, 4).join(', ')})` : 'same'}${gained.length ? `  + ${cnt(gained)}` : ''}${lost.length ? `  - ${cnt(lost)}` : ''}${ok ? '' : '  (score change NOT explained by the problems)'}`);
    }
    console.log(`\n${n} docs: geometry identical in ${geoSame}, score change fully explained by gained/lost problems in ${explained}`);
    process.exit(0);
  }
  for (const n of Object.keys(A).sort()) {
    const x = A[n], y = B[n];
    if (!y) { console.log(`${n}: missing in after`); diff++; continue; }
    if (x.error || y.error) { console.log(`${n}: ${x.error ? 'before ERROR ' + x.error : ''} ${y.error ? 'after ERROR ' + y.error : ''}`); if (!!x.error !== !!y.error) diff++; continue; }
    const notes = [];
    if (x.score !== y.score) notes.push(`score ${x.score} -> ${y.score}`);
    if (x.tris !== y.tris) notes.push(`tris ${x.tris} -> ${y.tris}`);
    const geo = [], col = [];
    for (const p of new Set([...Object.keys(x.parts), ...Object.keys(y.parts)])) {
      const u = x.parts[p], v = y.parts[p];
      if (!u || !v) geo.push(`${p} ${u ? 'gone' : 'new'}`);
      else if (u.geo !== v.geo) geo.push(`${p} ${u.tris}->${v.tris}`);
      else if (u.col !== v.col) col.push(p);
    }
    if (geo.length) notes.push(`geometry differs: ${geo.slice(0, 8).join(', ')}${geo.length > 8 ? ` +${geo.length - 8}` : ''}`);
    if (col.length) notes.push(`colours differ: ${col.slice(0, 8).join(', ')}`);
    const pa = new Set(x.problems.map(key)), pb = new Set(y.problems.map(key));
    const gained = [...pb].filter((k) => !pa.has(k)), lost = [...pa].filter((k) => !pb.has(k));
    if (gained.length) notes.push(`new problems:\n${gained.map((g) => '     + ' + g.slice(0, 400)).join('\n')}`);
    if (lost.length) notes.push(`gone problems:\n${lost.map((g) => '     - ' + g.slice(0, 200)).join('\n')}`);
    if (!geo.length && !col.length && x.glbHash !== y.glbHash) notes.push(`GLB bytes differ (${x.glb} -> ${y.glb})`);
    if (notes.length) { diff++; console.log(`${n}: ${notes.join('; ')}`); } else same++;
  }
  console.log(`\n${same} identical, ${diff} differ, of ${Object.keys(A).length}`);
} else console.log('usage: regress.mjs snapshot <dir> <out.json> [--only=a,b] [--resume] | compare <before.json> <after.json>');
