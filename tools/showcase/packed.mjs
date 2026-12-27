// Examples packed from finished models of three other projects: a capsule hotel, a motor pool, a set of RTS robots. Like
// tools/bases/packed.mjs it takes their docs (models/<doc>.rig.json, or --from=<folder>), takes off what belonged to a game
// (team marks) and writes examples/<name>.rig.json, the copy that ships.
//   node tools/showcase/packed.mjs [--only=rts_worker] [--from=<folder holding the docs>]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Forge } from '../../core/forge.js';
import { pack } from '../bases/pack.mjs';
import { landPieces } from './floor.mjs';

process.chdir(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..'));
const arg = (k) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3), FROM = arg('from') || 'models', only = arg('only')?.split(',');
// (the hotel's printed signs were pictures: a plain colour stands in for each)
const HOTEL = { material: ['yo_', 'hotel_'], set: { title: { color: '#ffd23f' }, words: { color: '#7a4a12' }, pod_console: { color: '#2b6f9e' }, console0: { color: '#2b6f9e' }, console1: { color: '#2b6f9e' }, pod_no: { color: '#27406e' }, no0: { color: '#27406e' }, no1: { color: '#27406e' } } }, TANK = { material: ['mm_', 'army_'], cut: [/^team(_\d+)?$/], add: [{ op: 'settings', zfightFix: 'recess' }] }, RTS = { material: ['ct_', 'rts_'], pieces: true };
const LIST = {
  capsule_pod: ['yo_pod_single', HOTEL], capsule_bunks: ['yo_pod_stack_side', HOTEL], claw_machine: ['yo_claw_machine', HOTEL], lucky_cat: ['yo_maneki_neko', HOTEL],
  light_tank: ['mm_light_tank', TANK], tank_2076: ['mm_mbt_2076', TANK], tank_2126: ['mm_mbt_2126', TANK],
  rts_worker: ['ct_fitter', RTS], rts_gunner: ['ct_piper', RTS], rts_steamroller: ['ct_steamroller', RTS], rts_tower: ['ct_standpipe', RTS], rts_ore_field: ['ct_orefield', RTS],
};
for (const [name, [doc, how]] of Object.entries(LIST)) {
  if (only && !only.includes(name)) continue;
  const from = path.join(FROM, `${doc}.rig.json`);
  if (!fs.existsSync(from)) { console.log(`${name}: ${doc}.rig.json is not in ${FROM}; the shipped example is left as it is`); continue; }
  let ops = pack(JSON.parse(fs.readFileSync(from, 'utf8')).ops, how);
  // these robots build themselves out of loose pieces, and come apart again: in those clips the pieces pass through each
  // other on purpose. Each such pair is declared; a clash in any other clip stops the build.
  if (how.pieces) ops = (await landPieces(name, ops)).ops; // (they land on the floor, not under it)
  if (how.pieces) for (let turn = 0; turn < 4; turn++) {
    const c = await new Forge(name, { ops }).check({ flex: true }), all = (c.mech?.clipPairs || []).flatMap((x) => x.pairs.map((p) => ({ clip: x.clip, ...p })));
    const bad = all.filter((h) => !/^(spawn|construct|death|explode|deplete)$/.test(h.clip)); if (bad.length) throw new Error(`${name}: ${bad[0].clip} clashes: ${bad[0].parts.join(' / ')}`);
    if (!all.length) break;
    const pairs = new Map(all.map((h) => [[...h.parts].sort().join('|'), h.parts])); for (const o of ops) if (o.op === 'allow_overlap') pairs.delete([o.a, o.b].sort().join('|'));
    if (!pairs.size) break;
    ops = [...ops, ...[...pairs.values()].map(([a, b]) => ({ op: 'allow_overlap', a, b, why: 'loose pieces pass each other as it assembles and comes apart' }))];
  }
  const c = await new Forge(name, { ops }).check({ flex: true });
  fs.writeFileSync(`examples/${name}.rig.json`, `{"format":"rig-forge/1","name":"${name}","ops":[\n${ops.map((o) => JSON.stringify(o)).join(',\n')}\n]}\n`);
  console.log(`${name}: score ${c.score}, ${(fs.statSync(`examples/${name}.rig.json`).size / 1024).toFixed(0)} KB${c.problems.filter((p) => p.severity !== 'info').map((p) => `\n   ${p.code}: ${p.msg.slice(0, 200)}`).join('')}`);
}
process.exit(0);
