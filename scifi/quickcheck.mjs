// Short `check` report for a big mechanical doc: score plus one line per problem (the MCP tool returns everything).
//   node scifi/quickcheck.mjs <doc> [--noclash]
import { openDoc } from '../core/forge.js';
const doc = process.argv[2], t0 = Date.now(), fg = openDoc(doc), r = await fg.check({ flex: true });
console.log(`score ${r.score}  tris ${r.stats.tris}  bones ${r.stats.bones}  parts ${r.mech?.rigidParts}  ${Date.now() - t0} ms`);
for (const p of r.problems) console.log(`${p.severity.padEnd(5)} ${p.code.padEnd(14)} ${p.msg.slice(0, 230)}`);
process.exit(0);
