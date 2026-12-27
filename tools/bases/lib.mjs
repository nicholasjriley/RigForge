// Shared harness for shipped-base generators (one .mjs per category in this folder).
//   import { base, run } from './lib.mjs';
//   base({ type, aliases, description, next, height, ops, gestures: [ {op:'gesture', kind:'wave', into:'idle'}, ... ] });
//   await run();          // node <category>.mjs [--write] [--only=type,type]
// For each base: builds it, runs the full check (flex on), tries each listed gesture on top of it, and always writes
// rig-forge/models/zz_base_<type>.rig.json (render it with the rig-forge render tool, doc 'zz_base_<type>').
// --write also writes rig-forge/bases/<type>.json (the shipped base), refusing built-in words and names/aliases
// another shipped base already uses.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Forge } from '../../core/forge.js';
import { builtinWord } from '../../mcp/lite.js';
import { RESERVED } from '../../mcp/bases.js';
import { rich } from './rich.mjs';

const RF = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const todo = [];

// Base review 2026-12-19 (docs/BASES.md "Review"): ops appended to a base after its generator (and after rich), for
// faults the full check measured but its score did not count: parts meshed away, paint that colours nothing, folds.
const spots = (ids) => ids.map((id) => ({ op: 'remove_shape', id }));
const FIX = {
  goat: [{ op: 'settings', groupDetail: { pupils: 0.0025 } }], // the pupils meshed to nothing: gold eyes without pupils
  crocodile: [{ op: 'settings', groupTris: { teeth: 900 } }], // 5524 -> 44 tris: the teeth were simplified into nubs
  owl: [{ op: 'settings', groupTris: { talons: 1400 } }], // 5292 -> 54 tris
  snail: [{ op: 'settings', groupTris: { eyes: 500 } }],
  ladybug: [{ op: 'settings', groupTris: { eyes: 900 } }],
  snowman: [{ op: 'settings', unfold: true, groupTris: { sticks: 1600 } }], // stick arms: fragments + dark fold slits
  witch: [{ op: 'settings', unfold: true }], // a fold slit across the hair
  yeti: [{ op: 'settings', unfold: true }], // a fold slit across a hand
  // paint that the v2 starter body left off the surface (it colours nothing) or between vertices (never shows)
  giraffe: spots(['spot_chest_16', 'spot_hips_6', 'spot_neck_10', 'spot_neck_17', 'spot_neck_24', 'spot_neck_25', 'spot_neck_26', 'spot_upperArm.R_1', 'spot_chest_24', 'spot_upperArm.R_0', 'spot_upperLeg.L_3', 'spot_upperLeg.R_3']),
  seal: spots(['spot3', 'spot6', 'spot7']),
  // the alien had no mouth or nostrils: paint 2-4 cm inside the v2 head; deep paint ellipsoids reach its surface
  alien: [{ op: 'edit_shape', id: 'mouth', set: { center: { at: 'head@0.16', offset: [0, 0, 0.09] }, radii: [0.022, 0.005, 0.05] } },
    { op: 'edit_shape', id: 'nostril.L', set: { kind: 'ellipsoid', radius: null, radii: [0.006, 0.006, 0.05], center: { at: 'head@0.24', offset: [0.009, 0, 0.1] } }, mirror: true }],
  // 2026-12-27: clips that went under the floor (check clip-sinks)
  turkey: [{"op":"add_clip","name":"flap","onto":"flap","keepLoop":true,"root":[[0,[0,0.018,0]],[0.05,[0,0.018,0]],[0.1,[0,0.014,0]],[0.15,[0,0.008,0]],[0.2,[0,0,0]],[0.4,[0,0,0]],[0.45,[0,0.008,0]],[0.5,[0,0.014,0]],[0.55,[0,0.018,0]],[0.6,[0,0.018,0]]]}],
  chicken: [{"op":"add_clip","name":"flap","onto":"flap","keepLoop":true,"root":[[0,[0,0.02,0]],[0.05,[0,0.02,0]],[0.1,[0,0.016,0]],[0.15,[0,0.01,0]],[0.2,[0,0,0]],[0.4,[0,0,0]],[0.45,[0,0.01,0]],[0.5,[0,0.016,0]],[0.55,[0,0.02,0]],[0.6,[0,0.02,0]]]}],
  duck: [{"op":"add_clip","name":"flap","onto":"flap","keepLoop":true,"root":[[0,[0,0.021,0]],[0.05,[0,0.021,0]],[0.1,[0,0.016,0]],[0.15,[0,0.01,0]],[0.2,[0,0,0]],[0.4,[0,0,0]],[0.45,[0,0.01,0]],[0.5,[0,0.016,0]],[0.55,[0,0.021,0]],[0.6,[0,0.021,0]]]}],
  owl: [{"op":"add_clip","name":"flap","onto":"flap","keepLoop":true,"root":[[0,[0,0.013,0]],[0.05,[0,0.013,0]],[0.1,[0,0.01,0]],[0.15,[0,0.005,0]],[0.2,[0,0,0]],[0.4,[0,0,0]],[0.45,[0,0.005,0]],[0.5,[0,0.01,0]],[0.55,[0,0.013,0]],[0.6,[0,0.013,0]]]}],
  rowboat: [{"op":"contract","ground":{"bind":false,"clips":{"row":false,"rock":false}}}], // afloat: the hull and the oar blades dip under y = 0 on purpose
  mimic: [{"op":"add_clip","name":"chomp","onto":"chomp","keepLoop":true,"root":[[0,[0,0.011,0]],[0.1333,[0,0.02,0]],[0.2667,[0,0.02,0]],[0.4,[0,0.017,0]],[0.5333,[0,0.014,0]],[0.6667,[0,0.017,0]],[0.8,[0,0.02,0]],[0.9333,[0,0.02,0]],[1.0667,[0,0.014,0]],[1.2,[0,0.013,0]],[1.3333,[0,0.01,0]],[1.4667,[0,0.006,0]],[1.6,[0,0.011,0]]]},{"op":"add_clip","name":"walk","onto":"walk","keepLoop":true,"root":[[0,[0,0.017,0]],[0.05,[0,0.017,0]],[0.1,[0,0.013,0]],[0.15,[0,0.006,0]],[0.2,[0,0.013,0]],[0.25,[0,0.017,0]],[0.35,[0,0.017,0]],[0.4,[0,0.013,0]],[0.45,[0,0.006,0]],[0.5,[0,0.013,0]],[0.55,[0,0.017,0]],[0.6,[0,0.017,0]]]}],
  penguin: [{"op":"add_clip","name":"waddle","onto":"waddle","keepLoop":true,"root":[[0,[0,0.021,0]],[0.0667,[0,0.021,0]],[0.1333,[0,0.013,0]],[0.2,[0,0,0]],[0.2667,[0,0.011,0]],[0.3333,[0,0.021,0]],[0.4667,[0,0.021,0]],[0.5333,[0,0.013,0]],[0.6,[0,0,0]],[0.6667,[0,0.011,0]],[0.7333,[0,0.021,0]],[0.8,[0,0.021,0]]]}],
  wizard: [{"op":"edit_solid","name":"staff_shaft","set":{"from":{"at":"hand.R.mid","offset":[0,-0.7,0]}}}], // the staff too, 6 cm
};
for (const [type, ops] of Object.entries({ // (these have fixes above already)
  crocodile: [{"op":"add_clip","name":"walk","onto":"walk","keepLoop":true,"interp":"smooth","keys":{"tail_1":[[0,[0,0,0]],[0.1667,[0,4.24,0]],[0.3333,[0,6,0]],[0.5,[0,4.24,0]],[0.6666,[0,0,0]],[0.8333,[0,-4.24,0]],[1,[0,-6,0]],[1.1666,[0,-4.24,0]],[1.3333,[0,0,0]]],"tail_2":[[0,[0,-3.39,0]],[0.1667,[0,1.11,0]],[0.3333,[0,4.95,0]],[0.5,[0,5.9,0]],[0.6666,[0,3.39,0]],[0.8333,[0,-1.11,0]],[1,[0,-4.95,0]],[1.1666,[0,-5.9,0]],[1.3333,[0,-3.39,0]]],"tail_3":[[0,[0,-5.59,0]],[0.1667,[0,-2.42,0]],[0.3333,[0,2.17,0]],[0.5,[0,5.49,0]],[0.6666,[0,5.59,0]],[0.8333,[0,2.42,0]],[1,[0,-2.17,0]],[1.1666,[0,-5.49,0]],[1.3333,[0,-5.59,0]]],"tail_4":[[0,[0,-5.84,0]],[0.1667,[0,-5.1,0]],[0.3333,[0,-1.36,0]],[0.5,[0,3.17,0]],[0.6666,[0,5.84,0]],[0.8333,[0,5.1,0]],[1,[0,1.36,0]],[1.1666,[0,-3.17,0]],[1.3333,[0,-5.84,0]]],"tail_5":[[0,[0,-4.05,0]],[0.1667,[0,-5.99,0]],[0.3333,[0,-4.42,0]],[0.5,[0,-0.26,0]],[0.6666,[0,4.05,0]],[0.8333,[0,5.99,0]],[1,[0,4.42,0]],[1.1666,[0,0.26,0]],[1.3333,[0,-4.05,0]]],"tail_6":[[0,[0,-0.85,0]],[0.1667,[0,-4.8,0]],[0.3333,[0,-5.94,0]],[0.5,[0,-3.6,0]],[0.6666,[0,0.85,0]],[0.8333,[0,4.8,0]],[1,[0,5.94,0]],[1.1666,[0,3.6,0]],[1.3333,[0,-0.85,0]]]}},{"op":"add_clip","name":"walk","onto":"walk","keepLoop":true,"root":[[0,[0,0.014,0]],[0.1111,[0,0.028,0]],[0.2222,[0,0.031,0]],[0.3333,[0,0.031,0]],[0.4444,[0,0.027,0]],[0.5556,[0,0.017,0]],[0.6667,[0,0.014,0]],[0.7778,[0,0.028,0]],[0.8889,[0,0.031,0]],[1,[0,0.031,0]],[1.1111,[0,0.027,0]],[1.2222,[0,0.017,0]],[1.3333,[0,0.014,0]]]}], // the trot swung the long tail up and down, its tip 18 cm under the floor: it sweeps from side to side
  witch: [{"op":"edit_solid","name":"broom_shaft","set":{"from":{"at":"hand.R.mid","offset":[0,-0.4,0]}}},{"op":"edit_solid","name":"broom_bristles","translate":[0,0.2,0]},{"op":"edit_solid","name":"broom_tie","translate":[0,0.2,0]}], // the broom, held lower in idle and walk, went 15 cm under the floor
  seal: [{"op":"add_clip","name":"flop","onto":"flop","keepLoop":true,"root":[[0,[0,0.006,0]],[0.1,[0,0.005,0]],[0.2,[0,0.031,0]],[0.3,[0,0.074,0]],[0.4,[0,0.115,0]],[0.5,[0,0.139,0]],[0.7,[0,0.139,0]],[0.8,[0,0.106,0]],[0.9,[0,0.008,0]],[1.1,[0,0.008,0]],[1.2,[0,0.006,0]]]},{"op":"add_clip","name":"idle","onto":"idle","keepLoop":true,"root":[[0,[0,0,0]],[0.2667,[0,0,0]],[0.5333,[0,0.015,0]],[0.8,[0,0.038,0]],[1.0667,[0,0.055,0]],[1.3333,[0,0.062,0]],[1.8667,[0,0.062,0]],[2.1333,[0,0.055,0]],[2.4,[0,0.038,0]],[2.6667,[0,0.015,0]],[2.9333,[0,0,0]],[3.2,[0,0,0]]]}],
})) FIX[type].push(...ops);
export function base(spec) { todo.push(spec); }

const word = (s) => String(s || '').toLowerCase().trim().replace(/[\s-]+/g, '_');
function shippedNames(except) {
  const names = new Map();
  for (const f of fs.readdirSync(path.join(RF, 'bases')).filter((x) => x.endsWith('.json'))) {
    try { const b = JSON.parse(fs.readFileSync(path.join(RF, 'bases', f), 'utf8')); if (b.type === except) continue; for (const n of [b.type, ...(b.aliases || [])]) names.set(word(n), b.type); } catch {}
  }
  return names;
}

export async function run() {
  const write = process.argv.includes('--write');
  const only = (process.argv.find((a) => a.startsWith('--only=')) || '').slice(7).split(',').filter(Boolean);
  const rows = [];
  for (const b of todo) {
    if (only.length && !only.includes(b.type)) continue;
    // rich: the ops are written for the plain starter body and moved onto the shaped one (rich.mjs holds the options)
    if (b.rich) { b.ops = rich(b.ops, b.rich); delete b.rich; }
    if (FIX[b.type]) b.ops = [...b.ops, ...FIX[b.type]];
    const row = { type: b.type, score: '?', problems: '', clips: '', gestures: [], wrote: false };
    try {
      const t = word(b.type);
      if (builtinWord(t) || RESERVED.includes(t)) throw new Error(`'${t}' is a built-in new_model word: pick another type name`);
      const fg = new Forge(`zz_base_${t}`, { ops: b.ops });
      const rep = await fg.check({ flex: true });
      row.score = rep.score;
      row.problems = rep.problems.filter((p) => p.severity !== 'info').map((p) => `${p.severity} ${p.code}: ${p.msg.slice(0, 150)}`).join(' | ');
      row.clips = fg.state.clips.map((c) => c.name).join(',');
      const lo = Math.min(...fg.state.bones.filter((x) => !x.fx && !x.control).flatMap((x) => [x.head[1], x.tail[1]]));
      row.lowBone = Math.round(lo * 1000) / 1000;
      for (const g of b.gestures || []) {
        try { new Forge('g', { ops: [...b.ops, g] }); row.gestures.push(`ok ${g.kind}${g.into ? '>' + g.into : ''}`); }
        catch (e) { row.gestures.push(`FAIL ${g.kind}: ${String(e.message).slice(0, 140)}`); }
      }
      fs.writeFileSync(path.join(RF, 'models', `zz_base_${t}.rig.json`), JSON.stringify({ format: 'rig-forge/1', name: `zz_base_${t}`, ops: b.ops }, null, 1));
      if (write) {
        const taken = shippedNames(t), clash = [t, ...(b.aliases || [])].map(word).filter((n) => taken.has(n));
        const aliases = (b.aliases || []).map(word).filter((a) => !taken.has(a) && !builtinWord(a) && !RESERVED.includes(a) && a !== t);
        if (taken.has(t)) throw new Error(`type '${t}' is already an alias of shipped base '${taken.get(t)}'`);
        if (clash.length) row.droppedAliases = clash;
        fs.writeFileSync(path.join(RF, 'bases', `${t}.json`), JSON.stringify({ type: t, aliases, ...(b.offer?.length ? { offer: b.offer } : {}), description: b.description, next: b.next, ...(b.height ? { height: b.height } : {}), saved: new Date().toISOString(), from: `tools/bases/${path.basename(process.argv[1])}`, ops: b.ops }, null, 1));
        row.wrote = true;
      }
    } catch (e) { row.error = String(e.message).slice(0, 300); }
    rows.push(row);
    console.log(`\n## ${row.type}: score ${row.score}${row.wrote ? ' (written)' : ''}${row.error ? '\n  ERROR ' + row.error : ''}\n  clips: ${row.clips}  lowest bone y ${row.lowBone}\n  problems: ${row.problems || 'none'}\n  gestures: ${row.gestures.join(' ; ') || '-'}${row.droppedAliases ? '\n  aliases dropped (taken): ' + row.droppedAliases.join(', ') : ''}`);
  }
  return rows;
}
