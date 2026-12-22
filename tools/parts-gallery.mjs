// The kit parts gallery: every add_part part on its own plinth in a grid, the moving ones moving in a 'showcase' clip.
// Built with add_part itself, the way a model would use it, so it is also a test that every part still builds, sits
// where it should, stays connected and clears itself through its travel.
//   node tools/parts-gallery.mjs            -> models/parts_gallery.rig.json (+ the check), npm run gallery
//   viewer: http://localhost:<port>/?doc=parts_gallery&clip=showcase&play=1&labels=1  (each plinth's bone is cell_<part>)
// galleryOps() is exported for tools/test.mjs.
import { Forge, openDoc } from '../core/forge.js';
import { addPart, PARTS } from '../mcp/parts.js';
import { briefReport } from '../core/check.js';

const COLS = 6, DX = 3.2, DZ = 3.6;
const r3 = (v) => v.map((x) => Math.round(x * 1000) / 1000);
// stand: 'top' = a low plinth (parts on its top), 'face' = a block (parts on its front face, toward the viewer),
// 'post' = a narrow post (a wheel beside it), 'pier' = a body block on a column (legs, nacelles beside it)
const CELLS = [
  ['turret', 'top', { on: 'plinth_turret', side: 'top' }],
  ['gun', 'top', { on: 'plinth_gun', side: 'top' }],
  ['sensor_head', 'top', { on: 'plinth_sensor_head', side: 'top' }],
  ['hatch', 'top', { on: 'plinth_hatch', side: 'top', size: [0.6, 0.6, 0.04] }],
  ['boom', 'top', { on: 'plinth_boom', side: 'back', length: 1.6, stages: 1, size: [0.2, 0.24] }],
  ['wheel', 'post', {}],
  ['leg', 'pier', {}],
  ['nacelle', 'pier', {}],
  ['exhaust', 'top', { on: 'plinth_exhaust', side: 'top', h: 0.6 }],
  ['antenna', 'top', { on: 'plinth_antenna', side: 'top' }],
  ['container', 'top', { on: 'plinth_container', side: 'top', size: [0.9, 0.6, 1.2] }],
  ['stowage_box', 'top', { on: 'plinth_stowage_box', side: 'top' }],
  ['lamp', 'face', { on: 'block_lamp', side: 'front', uv: [0.75, 0.6], mirror: true }],
  ['light_bar', 'face', { on: 'block_light_bar', side: 'front', uv: [0.5, 0.7], length: 0.8 }],
  ['vent', 'top', { on: 'plinth_vent', side: 'top', size: [0.6, 0.4] }],
  ['hazard', 'face', { on: 'block_hazard', side: 'front', size: [0.9, 0.2], count: 5 }],
  ['plates', 'face', { on: 'block_plates', side: 'front', size: [1.1, 0.7], nu: 3, nv: 2 }],
  ['window', 'face', { on: 'block_window', side: 'front', size: [0.8, 0.4] }],
  ['grab_rail', 'face', { on: 'block_grab_rail', side: 'front', uv: [0.5, 0.65], length: 0.6 }],
  ['bolts', 'face', { on: 'block_bolts', side: 'front', count: 8, spacing: 0.12 }],
  ['box', 'top', { on: 'plinth_box', side: 'top', size: [0.4, 0.3, 0.5] }],
  ['cylinder', 'top', { on: 'plinth_cylinder', side: 'top', radius: 0.08, length: 0.6 }],
  ['sphere', 'top', { on: 'plinth_sphere', side: 'top', radius: 0.2 }],
];

export async function galleryOps() {
  const missing = Object.keys(PARTS).filter((p) => !CELLS.some(([n]) => n === p));
  if (missing.length) throw new Error(`parts gallery: no cell for ${missing.join(', ')} (add them to CELLS)`);
  const rows = Math.ceil(CELLS.length / COLS), W = COLS * DX, D = rows * DZ;
  const at = (i) => [(i % COLS) * DX - ((COLS - 1) * DX) / 2, Math.floor(i / COLS) * -DZ + ((rows - 1) * DZ) / 2];
  const look = (c) => ({ color: c, material: 'paint' });
  let ops = [
    { op: 'settings', maxTris: 80000 },
    { op: 'add_bone', name: 'root', head: [0, 0, 0], tail: [0, 0.3, 0] },
    { op: 'add_solid', name: 'ground', kind: 'box', center: [0, -0.025, 0], size: r3([W + 1, 0.05, D + 1]), bone: 'root', ...look('#202327') },
  ];
  const cells = {};
  for (const [i, [part, stand]] of CELLS.entries()) {
    const [cx, cz] = at(i), b = `cell_${part}`;
    cells[part] = { cx, cz, b };
    ops.push({ op: 'add_bone', name: b, parent: 'root', head: r3([cx, 0.05, cz]), tail: r3([cx, 0.35, cz]) });
    if (stand === 'top') ops.push({ op: 'add_solid', name: `plinth_${part}`, kind: 'box', center: r3([cx, 0.175, cz]), size: [1.6, 0.35, 1.6], bone: b, chamfer: 0.02, ...look('#3a3f46') });
    if (stand === 'face') ops.push({ op: 'add_solid', name: `block_${part}`, kind: 'box', center: r3([cx, 0.5, cz]), size: [1.4, 1.0, 0.6], bone: b, chamfer: 0.02, ...look('#3a3f46') });
    if (stand === 'post') ops.push({ op: 'add_solid', name: `post_${part}`, kind: 'box', center: r3([cx, 0.45, cz]), size: [0.4, 0.9, 0.4], bone: b, chamfer: 0.02, ...look('#3a3f46') });
    if (stand === 'pier') {
      ops.push({ op: 'add_solid', name: `column_${part}`, kind: 'box', center: r3([cx, 0.625, cz]), size: [0.24, 1.25, 0.24], bone: b, ...look('#3a3f46') });
      ops.push({ op: 'add_solid', name: `body_${part}`, kind: 'box', center: r3([cx, 1.45, cz]), size: [0.5, 0.4, 0.7], bone: b, chamfer: 0.02, ...look('#4a5058') });
    }
  }
  // the parts, each by add_part on what it stands on
  const made = {}, notes = [];
  const lw = 0.16, hx = 0.25 + lw / 2 + 0.035, hy = 1.25 + 0.4 * 0.3;
  for (const [part, stand, args] of CELLS) {
    const { cx, cz, b } = cells[part];
    let a = { part, name: part, ...args };
    if (part === 'wheel') a = { part, name: part, parent: b, at: r3([cx + 0.2 + 0.04 + 0.11, 0.36, cz]), radius: 0.35, width: 0.22 };
    if (part === 'leg') {
      // hips on spacers off the body's sides, as new_model's walker has them
      for (const sg of [1, -1]) ops.push({ op: 'add_solid', name: `hip_spacer_${sg > 0 ? 'L' : 'R'}`, kind: 'cylinder', from: r3([cx + sg * 0.24, hy, cz]), to: r3([cx + sg * (hx - lw * 0.6), hy, cz]), radius: r3([lw * 0.42])[0], bone: b, ...look('#4a5058') });
      a = { part, name: part, parent: b, hip: r3([cx + hx, hy, cz]), knee: r3([cx + hx, hy * 0.5, cz + 0.25]), ankle: r3([cx + hx, 0.12, cz]), toe: r3([cx + hx, 0.04, cz + 0.35]), width: lw, mirror: true };
    }
    if (part === 'nacelle') a = { part, name: part, parent: b, at: r3([cx + 0.25 + 0.4 + 0.15, 1.45, cz]), radius: 0.4, length: 0.9, mirror: true };
    const r = await addPart(new Forge('parts_gallery', { ops }), a);
    ops = [...ops, ...r.ops];
    made[part] = r.made;
    notes.push(...r.notes.map((n) => `${part}: ${n}`));
  }
  // the showcase: 4 s, looping; every moving part moves and comes back (legs swing in turn, by FK)
  const T = 4, k = {};
  const swing = (b, v, at1 = 1, at2 = 2) => { k[b] = [[0, 0], [at1, v], [at2, 0], [T, 0]]; };
  const m = (p, i = 0) => made[p][i];
  k[m('wheel').bone] = [[0, 0], [T, 720]];
  k[m('turret').bone] = [[0, 0], [1, 60], [2, 0], [3, -60], [T, 0]];
  if (m('turret').gun) k[m('turret').gun] = [[0, 0], [1, -15], [2, 0], [3, -15], [T, 0]];
  k[m('hatch').bone] = [[0, 0], [1.5, m('hatch').open], [2.5, m('hatch').open], [T, 0]];
  k[m('boom').bone] = [[0, 0], [1.5, -40], [2.5, -40], [T, 0]];
  for (const st of m('boom').stages || []) k[st.bone] = [[0, 0], [1.5, Math.round(st.ext * 90) / 100], [2.5, Math.round(st.ext * 90) / 100], [T, 0]];
  for (const [i, L] of made.leg.entries()) { const t0 = i ? 2 : 0; k[L.thigh] = [[0, 0], [t0 + 1, -25], [t0 + 2, 0], ...(t0 ? [] : [[T, 0]])].sort((x, y) => x[0] - y[0]); k[L.shin] = [[0, 0], [t0 + 1, 35], [t0 + 2, 0], ...(t0 ? [] : [[T, 0]])].sort((x, y) => x[0] - y[0]); }
  for (const L of made.leg) for (const bn of [L.thigh, L.shin]) { const ks = k[bn]; if (ks[ks.length - 1][0] < T) ks.push([T, 0]); if (ks[0][0] > 0) ks.unshift([0, 0]); }
  k[m('sensor_head').pan] = [[0, 0], [1, 60], [3, -60], [T, 0]];
  k[m('sensor_head').tilt] = [[0, 0], [2, 20], [T, 0]];
  for (const n of made.nacelle) k[n.bone] = [[0, 0], [1.5, n.hover], [2.5, n.hover], [T, 0]];
  swing(m('exhaust').cap, 30, 0.5, 1);
  k[m('gun').mount] = [[0, 0], [2, 90], [T, 0]];
  k[m('gun').bone] = [[0, 0], [1, -20], [2, 0], [3, -20], [T, 0]];
  ops.push({ op: 'add_clip', name: 'showcase', duration: T, interp: 'smooth', ik: false, keys: k });
  ops.push({ op: 'allow_overlap', a: 'ground', b: 'leg_foot*', why: 'the leg exhibit stands on the floor: its toes reach it at the ankle limits' });
  ops.push({ op: 'mech_audit', root: ['ground'], ground: false });
  return { ops, made, notes };
}

if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}` || process.argv[1]?.endsWith('parts-gallery.mjs')) {
  const t0 = Date.now();
  const { ops, notes } = await galleryOps();
  const fg = openDoc('parts_gallery', { create: true });
  const { rep } = await fg.commitChecked(ops);
  console.log(`parts_gallery: ${ops.length} ops, ${Object.keys(PARTS).length} parts, ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  if (notes.length) console.log(`notes:\n- ${notes.join('\n- ')}`);
  console.log(briefReport(rep).split('\n').map((l) => l.slice(0, 400)).join('\n'));
}
