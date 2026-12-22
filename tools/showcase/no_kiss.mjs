// The rover and strider examples are the scifi kit units (scifi/kit_rover.gen.mjs, kit_strider.gen.mjs) without
// Gearfall's "kissing mode" (cartoon lips that pop out of the nose hatch: scifi/kiss_lips.mjs), which is a game joke,
// not something to show first. The nose hatch itself stays.
//   node tools/showcase/no_kiss.mjs models/kit_rover.rig.json examples/rover.rig.json rover
import fs from 'node:fs';

const [src, dst, name] = process.argv.slice(2);
const doc = JSON.parse(fs.readFileSync(src, 'utf8'));
const KISS = /lips|kiss|boop/i, CLIPS = new Set(['pucker', 'smooch', 'swoon', 'victory', 'unpucker']);
const gone = (o) => {
  if (o.op === 'add_clip' && CLIPS.has(o.name)) return true;
  if (o.op === 'mech_audit') return false;
  return KISS.test(JSON.stringify(o));
};
const ops = [];
for (const o of doc.ops) {
  if (gone(o)) continue;
  if (o.op === 'mech_audit') {
    const m = { ...o };
    if (m.free) { m.free = m.free.filter((f) => !KISS.test(f)); if (!m.free.length) delete m.free; }
    if (m.chains) m.chains = m.chains.filter((c) => !(Array.isArray(c) ? c : [c.from, c.to]).some((x) => CLIPS.has(x)));
    if (m.clash) { m.clash = m.clash.filter((p) => !p.some((x) => KISS.test(x))); if (!m.clash.length) delete m.clash; }
    if (m.contacts) m.contacts = m.contacts.filter((c) => !(Array.isArray(c.clip) ? c.clip : [c.clip]).some((x) => CLIPS.has(x)));
    ops.push(m);
  } else ops.push(o);
}
fs.writeFileSync(dst, JSON.stringify({ format: 'rig-forge/1', name: name || doc.name, ops }, null, 1) + '\n');
console.log(`${dst}: ${doc.ops.length} -> ${ops.length} ops`);
