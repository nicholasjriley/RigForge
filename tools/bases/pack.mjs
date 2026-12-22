// Makes a finished model's op list fit to ship: used for bases (packed.mjs) and examples (../showcase/packed.mjs).

// numbers: clip keys come at 8 decimals; 5 is under 0.001 degree, and equal first and last keys stay equal
export const r5 = (v) => typeof v === 'number' ? Math.round(v * 1e5) / 1e5 : Array.isArray(v) ? v.map(r5) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, r5(x)])) : v;
const idOf = (o) => o.id ?? o.name ?? '';
// every string of an op, mapped (material names appear in several fields)
const strings = (v, f) => typeof v === 'string' ? f(v) : Array.isArray(v) ? v.map((x) => strings(x, f)) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, strings(x, f)])) : v;

// a flying model is built round the origin, half under the ground: move every rest position up (clips are relative)
const PLACES = new Set(['to', 'head', 'tail', 'at', 'center', 'from', 'via', 'points']);
const up = (v, dy) => typeof v[0] === 'number' ? [v[0], r5(v[1] + dy), v[2]] : v.map((x) => up(x, dy));
const lifted = (o, dy) => /clip$|^set_joint$|^settings$/.test(o.op) ? o : Object.fromEntries(Object.entries(o).map(([k, v]) => [k, PLACES.has(k) && Array.isArray(v) && (Array.isArray(v[0]) || v.length === 3) && typeof v.flat()[0] === 'number' ? up(v, dy) : v]));

// cut: ids / names / clips to leave out (an op that names one goes too); set: {id: fields}; material: [old prefix, new prefix]
export function pack(source, { cut = [], set = {}, material, clips, add = [], lift = 0 }) {
  const gone = (s) => cut.some((c) => c instanceof RegExp ? c.test(s) : c === s);
  let ops = source.map(r5);
  ops = ops.filter((o) => !gone(idOf(o)) && !(o.bone && gone(o.bone)) && !(o.op === 'allow_overlap' && (gone(o.a) || gone(o.b))));
  const noCut = (m) => Object.fromEntries(Object.entries(m).filter(([bone]) => !gone(bone)));
  ops = ops.map((o) => /clip$/.test(o.op) ? { ...o, ...(o.keys ? { keys: noCut(o.keys) } : {}), ...(o.quats ? { quats: noCut(o.quats) } : {}) } : o);
  ops = ops.filter((o) => o.op !== 'mech_audit' && o.op !== 'contract'); // a game's own rules for the model
  if (clips) ops = ops.filter((o) => !/clip$/.test(o.op) || clips.includes(o.name));
  ops = ops.map((o) => (o.op === 'add_shape' || o.op === 'add_solid' || o.op === 'mark') && set[idOf(o)] ? { ...o, ...set[idOf(o)] } : o);
  if (lift) ops = ops.map((o) => lifted(o, lift));
  if (material) ops = strings(ops, (s) => s.startsWith(material[0]) ? material[1] + s.slice(material[0].length) : s);
  const text = JSON.stringify(ops.filter((o) => o.op !== 'add_material'));
  return [...ops.filter((o) => o.op !== 'add_material' || text.includes(`"${o.name}"`)), ...add];
}
