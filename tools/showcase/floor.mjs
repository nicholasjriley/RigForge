// A machine that falls to pieces: every loose piece stops at the floor instead of going through it.
//   landPieces(ops, clips) -> ops with the add_clip `moves` of the pieces that went under raised, frame by frame, by
//   just as much as that piece needs. For clips whose pieces are bones that nothing else moves (their parents stand still).
//   node tools/showcase/floor.mjs <examples/x.rig.json> [clip ...]   rewrites the file (default clips: death explode)
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { Forge } from '../../core/forge.js';
import { clipSampler, worldPose } from '../../core/anim.js';
import { quatRotate, sub } from '../../core/math.js';

export async function landPieces(name, ops, clips = ['death', 'explode']) {
  const F = new Forge(name, { ops }), built = await F.build(), bones = built.bones, by = new Map(bones.map((b) => [b.name, b])), r5 = (x) => Math.round(x * 1e5) / 1e5;
  const raised = [];
  const out = ops.map((o) => {
    if (o.op !== 'add_clip' || !clips.includes(o.name) || !o.moves) return o;
    const clip = F.state.clips.find((c) => c.name === o.name), S = clipSampler(clip, bones), fps = o.fps ?? 30, n = Math.round(S.duration * fps), moves = { ...o.moves };
    const at = Array.from({ length: n + 1 }, (_, i) => { const t = Math.min(S.duration, i / fps), p = S.fn(t); return { t: r5(t), off: p.offs || {}, W: worldPose(bones, p) }; });
    for (const b of Object.keys(o.moves)) {
      if (by.get(b)?.fx) continue;
      for (let x = by.get(by.get(b)?.parent); x; x = by.get(x.parent)) if (o.moves[x.name] || o.quats?.[x.name] || o.keys?.[x.name]) throw new Error(`${name} ${o.name}: '${b}' hangs from '${x.name}', which moves too`);
      const mine = built.parts.filter((p) => p.rigid === b); if (!mine.length) continue;
      const need = at.map(({ W }) => { const w = W.get(b), h = by.get(b).head; let y = 0; for (const p of mine) for (let i = 0; i < p.positions.length; i += 3) y = Math.min(y, w.p[1] + quatRotate(w.q, sub([p.positions[i], p.positions[i + 1], p.positions[i + 2]], h))[1]); return -y; });
      if (Math.max(...need) < 0.002) continue;
      raised.push(`${o.name} ${b} ${(Math.max(...need) * 100).toFixed(1)} cm`);
      const K = at.map(({ t, off }, i) => { const m = off[b] || [0, 0, 0]; return [t, [r5(m[0]), r5(m[1] + need[i]), r5(m[2])]]; });
      moves[b] = K.filter((k, i) => !i || i === K.length - 1 || [0, 1, 2].some((q) => Math.abs(K[i - 1][1][q] + K[i + 1][1][q] - 2 * k[1][q]) > 1e-4)); // (a key on a straight line says nothing)
    }
    return { ...o, moves };
  });
  return { ops: out, raised };
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const [file, ...clips] = process.argv.slice(2), doc = JSON.parse(fs.readFileSync(file, 'utf8')), r = await landPieces(doc.name, doc.ops, clips.length ? clips : undefined);
  fs.writeFileSync(file, `{"format":"rig-forge/1","name":"${doc.name}","ops":[\n${r.ops.map((o) => JSON.stringify(o)).join(',\n')}\n]}\n`);
  console.log(`${doc.name}: ${r.raised.join(', ') || 'nothing was under the floor'}`);
}
