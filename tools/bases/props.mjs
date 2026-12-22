// Shipped prop bases: lantern, candle, teapot, barrel, sword, shield, potion, book, torch, lamp, clock, cauldron,
// bell, signpost, mailbox, anvil.  node props.mjs [--write] [--only=candle,teapot]
import { base, run } from './lib.mjs';

// ---------- helpers ----------
const r3 = (v) => Math.round(v * 10000) / 10000;
const P = (a) => a.map(r3);
const bone = (name, head, tail, parent) => ({ op: 'add_bone', name, head: P(head), tail: P(tail), ...(parent ? { parent } : {}) });
const hinge = (b, axis, min, max) => ({ op: 'set_joint', bone: b, type: 'hinge', axis, min, max });
const look = (color, material, extra = {}) => ({ color, material, ...extra });
const box = (name, center, size, b, lk, extra = {}) => ({ op: 'add_solid', name, kind: 'box', center: P(center), size: P(size), bone: b, ...lk, ...extra });
const cyl = (name, from, to, radius, b, lk, extra = {}) => ({ op: 'add_solid', name, kind: 'cylinder', from: P(from), to: P(to), radius: r3(radius), bone: b, ...lk, ...extra });
const cone = (name, from, to, radius, tipRadius, b, lk, extra = {}) => ({ op: 'add_solid', name, kind: 'cone', from: P(from), to: P(to), radius: r3(radius), tipRadius: r3(tipRadius), bone: b, ...lk, ...extra });
const ball = (name, center, radius, b, lk, extra = {}) => ({ op: 'add_solid', name, kind: 'sphere', center: P(center), radius: r3(radius), bone: b, ...lk, ...extra });
const lathe = (name, from, to, profile, b, lk, extra = {}) => ({ op: 'add_solid', name, kind: 'revolve', from: P(from), to: P(to), profile: profile.map(P), bone: b, ...lk, ...extra });
const hull = (name, points, b, lk, extra = {}) => ({ op: 'add_solid', name, kind: 'hull', points: points.map(P), bone: b, ...lk, ...extra });
const slab = (name, center, profile, depth, b, lk, extra = {}) => ({ op: 'add_solid', name, kind: 'extrude', center: P(center), profile: profile.map(P), depth: r3(depth), bone: b, ...lk, ...extra });
const cut = (target, tool) => ({ op: 'boolean', target, tool, mode: 'subtract' });
const join = (target, tool) => ({ op: 'boolean', target, tool, mode: 'union' });
const AX = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] };
// a ring (torus) of tube radius r round an axis through center, ring radius R
const circle = (R, r, n = 10) => Array.from({ length: n }, (_, i) => { const a = (i / n) * 2 * Math.PI; return [R + r * Math.cos(a), r * Math.sin(a)]; });
const torus = (name, center, axis, R, r, b, lk, extra = {}) => lathe(name, center, center.map((v, i) => v + AX[axis][i] * 0.1), circle(R, r), b, lk, { segments: 20, ...extra });
// half a ring: the torus with the half on the -keep side cut away by a box
function halfRing(name, center, axis, R, r, keepDir, b, lk, extra = {}) {
  const s = (R + r) * 2.4, c = center.map((v, i) => v - keepDir[i] * s / 2);
  return [torus(name, center, axis, R, r, b, lk, extra), box(`${name}_cut`, c, [s, s, s], b, {}), cut(name, `${name}_cut`)];
}
// a tube along a polyline (cylinders + ball joints), all on one bone
function tube(name, pts, r, b, lk, extra = {}) {
  const ops = [];
  for (let i = 0; i < pts.length - 1; i++) ops.push(cyl(`${name}_${i + 1}`, pts[i], pts[i + 1], r, b, lk, { segments: 8, ...extra }));
  for (let i = 1; i < pts.length - 1; i++) ops.push(ball(`${name}_j${i}`, pts[i], r, b, lk, { segments: 8, ...extra }));
  return ops;
}

// ---------- palette ----------
const IRON = look('#4a4d55', 'iron'), DARKIRON = look('#36383e', 'iron'), BRASS = look('#c08a3e', 'gold'), GOLD = look('#e2b43c', 'gold');
const WOOD = look('#8a5a2b', 'wood'), DARKWOOD = look('#5e3b1a', 'wood'), LIGHTWOOD = look('#b07a43', 'wood');
const WAX = look('#f2e4c4', 'matte'), WICK = look('#2a2320', 'matte'), STEEL = look('#b9c0c8', 'steel');

// =====================================================================================================
// CANDLE (0.2 m): a brass chamberstick (dish, socket, finger ring) with a dripping wax candle; flame on bone wick
{
  const ops = [
    bone('root', [0, 0, 0], [0, 0.02, 0]),
    bone('candle', [0, 0.02, 0], [0, 0.152, 0], 'root'),
    bone('wick', [0, 0.152, 0], [0, 0.168, 0], 'candle'),
    lathe('dish', [0, 0, 0], [0, 1, 0], [[0, 0], [0.072, 0], [0.08, 0.008], [0.082, 0.018], [0.075, 0.02], [0.07, 0.011], [0.032, 0.009], [0.03, 0.032], [0.024, 0.034], [0, 0.034]], 'root', BRASS, { segments: 20 }),
    ...halfRing('finger_ring', [0.088, 0.016, 0], 'z', 0.017, 0.0055, [1, 0, 0], 'root', BRASS),
    lathe('wax', [0, 0, 0], [0, 1, 0], [[0, 0.03], [0.022, 0.03], [0.022, 0.148], [0.019, 0.154], [0.008, 0.149], [0, 0.149]], 'candle', WAX, { segments: 16 }),
    ...[[0.4, 0.035], [2.3, 0.05], [4.1, 0.028]].map(([a, len], i) => hull(`drip_${i + 1}`, [[Math.cos(a) * 0.021, 0.146, Math.sin(a) * 0.021], [Math.cos(a) * 0.021, 0.146 - len, Math.sin(a) * 0.021]], 'candle', WAX, { radius: 0.0055 - i * 0.0005, segments: 8 })),
    lathe('wax_pool', [0, 0, 0], [0, 1, 0], [[0, 0.03], [0.03, 0.03], [0.028, 0.036], [0, 0.036]], 'candle', WAX, { segments: 16 }),
    cyl('wick_thread', [0, 0.148, 0], [0, 0.163, 0], 0.0025, 'wick', WICK, { segments: 6 }),
    { op: 'gesture', kind: 'flame', name: 'flicker', style: 'calm', size: 0.01, height: 0.04 },
  ];
  base({ type: 'candle', aliases: ['taper', 'chamberstick', 'candlestick'], height: 0.2,
    description: 'a lit wax candle (0.2 m) in a brass chamberstick with a finger ring, wax drips down its side; the flame sits on bone wick; clip flicker (a calm candle flame, loops)',
    next: "make it act: gestures smoke {from:'wick.tail', color:'#e8e8ee'} (blown out wisp), drip {from:{at:'candle@0.6', offset:[0.022,0,0]}, color:'#f2e4c4'} (wax), flame {style:'gas', color:'#4cff6a'} (witch fire), sparkle {at:'wick.tail'}. render clip 'flicker' to see it.",
    ops,
    gestures: [
      { op: 'gesture', kind: 'smoke', from: 'wick.tail', color: '#e8e8ee', name: 'smoke' },
      { op: 'gesture', kind: 'drip', from: { at: 'candle@0.6', offset: [0.022, 0, 0] }, color: '#f2e4c4', name: 'drip' },
      { op: 'gesture', kind: 'flame', style: 'gas', color: '#4cff6a', name: 'witchfire' },
      { op: 'gesture', kind: 'sparkle', at: 'wick.tail', name: 'sparkle' },
    ] });
}

// =====================================================================================================
// LANTERN (0.35 m): an iron hurricane-style lantern: base, corner posts, glass, pyramid roof, a candle inside on bone
// wick, a bail handle on bone handle (hinge x) that sways
{
  const H0 = 0.03, H1 = 0.235, hw = 0.07;
  const ops = [
    bone('root', [0, 0, 0], [0, H0, 0]),
    bone('body', [0, H0, 0], [0, H1, 0], 'root'),
    bone('wick', [0, 0.098, 0], [0, 0.11, 0], 'body'),
    bone('handle', [0, 0.292, 0], [0, 0.345, 0], 'body'),
    hinge('handle', 'x', -40, 40),
    box('base_plate', [0, H0 / 2, 0], [0.17, H0, 0.17], 'root', DARKIRON, { chamfer: 0.006 }),
    ...[-1, 1].flatMap((sx) => [-1, 1].map((sz) => cyl(`post_${sx > 0 ? 'R' : 'L'}${sz > 0 ? 'F' : 'B'}`, [sx * hw, H0, sz * hw], [sx * hw, H1 + 0.01, sz * hw], 0.009, 'body', IRON, { segments: 8 }))),
    box('glass', [0, (H0 + H1) / 2 + 0.005, 0], [0.13, H1 - H0 - 0.01, 0.13], 'body', look('#ffd88a', 'gloss', { opacity: 0.35, emissive: '#ffb347', glow: 0.35 })),
    box('glass_in', [0, (H0 + H1) / 2 + 0.005, 0], [0.122, H1 - H0, 0.122], 'body', {}),
    cut('glass', 'glass_in'),
    box('top_plate', [0, H1 + 0.01, 0], [0.17, 0.02, 0.17], 'body', DARKIRON, { chamfer: 0.005 }),
    hull('roof', [...[-1, 1].flatMap((sx) => [-1, 1].flatMap((sz) => [[sx * 0.075, H1 + 0.02, sz * 0.075], [sx * 0.018, 0.3, sz * 0.018]]))], 'body', IRON),
    cyl('chimney_cap', [0, 0.3, 0], [0, 0.316, 0], 0.026, 'body', BRASS, { segments: 12 }),
    ...[-1, 1].map((sx) => cyl(`lug_${sx > 0 ? 'R' : 'L'}`, [sx * 0.025, 0.292, 0], [sx * 0.058, 0.292, 0], 0.006, 'body', DARKIRON, { segments: 8 })),
    ...halfRing('bail', [0, 0.292, 0], 'z', 0.053, 0.005, [0, 1, 0], 'handle', IRON),
    cyl('candle_stub', [0, H0, 0], [0, 0.1, 0], 0.017, 'body', WAX, { segments: 12 }),
    cyl('lantern_wick', [0, 0.098, 0], [0, 0.109, 0], 0.0022, 'wick', WICK, { segments: 6 }),
    { op: 'add_clip', name: 'idle', duration: 4, interp: 'smooth', keys: { handle: [[0, 0], [1, 16], [2, 0], [3, -12], [4, 0]] } },
    { op: 'gesture', kind: 'flame', into: 'idle', style: 'calm', size: 0.008, height: 0.03 },
  ];
  base({ type: 'lantern', aliases: ['hurricane_lantern', 'storm_lantern', 'hand_lantern'], height: 0.35,
    description: 'an iron lantern (0.35 m): base, four corner posts, amber glass, pyramid roof and a candle inside (flame on bone wick); the bail handle is on bone handle (hinge x, -40..40); clip idle (the handle sways, the flame flickers)',
    next: "make it act: gestures smoke {from:[0,0.316,0], color:'#e8e8ee'}, flame {style:'gas', color:'#6aa8ff', into:'idle'} (a blue ghost light), fireflies {at:'body.mid', radius:0.3}, dust_motes {beam:true}. render clip 'idle' to see it.",
    ops,
    gestures: [
      { op: 'gesture', kind: 'smoke', from: [0, 0.316, 0], color: '#e8e8ee', name: 'smoke' },
      { op: 'gesture', kind: 'flame', style: 'gas', color: '#6aa8ff', name: 'ghostlight' },
      { op: 'gesture', kind: 'fireflies', at: 'body.mid', radius: 0.3, name: 'fireflies' },
      { op: 'gesture', kind: 'dust_motes', beam: true, name: 'motes' },
    ] });
}

// =====================================================================================================
// TEAPOT (0.25 m): a round ceramic teapot: body on bone pot, hinged lid (bone lid), spout (bone spout), loop handle
{
  const TEAL = look('#3f8f9a', 'ceramic'), CREAM = look('#f3ead7', 'ceramic');
  const ops = [
    bone('root', [0, 0, 0], [0, 0.02, 0]),
    bone('pot', [0, 0.02, 0], [0, 0.163, 0], 'root'),
    bone('lid', [0, 0.164, -0.05], [0, 0.164, 0.05], 'pot'),
    hinge('lid', 'x', -100, 0),
    bone('spout', [0, 0.112, 0.145], [0, 0.17, 0.178], 'pot'),
    lathe('pot_body', [0, 0, 0], [0, 1, 0], [[0, 0], [0.055, 0], [0.058, 0.01], [0.07, 0.016], [0.095, 0.045], [0.106, 0.085], [0.099, 0.12], [0.077, 0.15], [0.052, 0.163], [0, 0.163]], 'pot', TEAL, { segments: 24 }),
    cyl('band', [0, 0.078, 0], [0, 0.094, 0], 0.1065, 'pot', CREAM, { segments: 24 }),
    lathe('foot', [0, 0, 0], [0, 1, 0], [[0, 0], [0.06, 0], [0.06, 0.012], [0, 0.012]], 'pot', CREAM, { segments: 24 }),
    cone('spout_root', [0, 0.055, 0.07], [0, 0.112, 0.145], 0.03, 0.02, 'pot', TEAL, { segments: 12 }),
    cone('spout_tip', [0, 0.112, 0.145], [0, 0.17, 0.178], 0.02, 0.014, 'spout', TEAL, { segments: 12 }),
    ...halfRing('handle', [0, 0.095, -0.08], 'x', 0.05, 0.011, [0, 0, -1], 'pot', TEAL, { segments: 16 }),
    lathe('lid_cap', [0, 0, 0], [0, 1, 0], [[0, 0.1645], [0.054, 0.1645], [0.051, 0.172], [0.032, 0.186], [0, 0.189]], 'lid', CREAM, { segments: 20 }),
    ball('lid_knob', [0, 0.2, 0], 0.014, 'lid', TEAL, { segments: 12 }),
    cyl('knob_stem', [0, 0.186, 0], [0, 0.195, 0], 0.007, 'lid', TEAL, { segments: 8 }),
    { op: 'add_clip', name: 'idle', duration: 3, keys: { lid: [[0, 0], [2.0, 0], [2.08, -7], [2.16, 0], [2.26, -5], [2.34, 0], [3, 0]] } },
    { op: 'gesture', kind: 'steam', into: 'idle', mode: 'steady', size: 0.009, reach: 0.09 },
  ];
  base({ type: 'teapot', aliases: ['tea_pot'], height: 0.21,
    description: 'a round teal ceramic teapot (0.21 m tall, 0.33 m spout to handle) with a cream band and foot: body on bone pot, lid on bone lid (hinge x at the back, 0 to -100 deg), spout on bone spout, loop handle at the back; clip idle (steam from the spout, the lid rattles)',
    next: "make it act: gestures drip {from:'spout.tail', color:'#6b3f1f'} (tea drips off the spout), hatch {bone:'lid'} (lid pops open), steam {mode:'whoosh'}, boil {pot:'pot', heat:'boil'}. render clip 'idle' to see it.",
    ops,
    gestures: [
      { op: 'gesture', kind: 'drip', from: 'spout.tail', color: '#6b3f1f', name: 'drip' },
      { op: 'gesture', kind: 'hatch', bone: 'lid', name: 'lid_pop' },
      { op: 'gesture', kind: 'steam', mode: 'whoosh', name: 'whistle' },
      { op: 'gesture', kind: 'boil', pot: 'pot', name: 'boil' },
    ] });
}

// =====================================================================================================
// BARREL (0.9 m): a bulging oak barrel with four iron hoops, a hinged lid (bone lid) and a brass tap (bone tap) that drips
{
  const prof = [[0, 0], [0.25, 0], [0.29, 0.15], [0.31, 0.43], [0.29, 0.71], [0.25, 0.86], [0, 0.86]];
  const rAt = (y) => { for (let i = 1; i < prof.length; i++) { const [r0, y0] = prof[i - 1], [r1, y1] = prof[i]; if (y <= y1 && y1 > y0) return r0 + ((r1 - r0) * (y - y0)) / (y1 - y0); } return 0.25; };
  const hoops = [[0.06, 0.12], [0.27, 0.32], [0.54, 0.59], [0.74, 0.8]];
  const ops = [
    bone('root', [0, 0, 0], [0, 0.05, 0]),
    bone('barrel', [0, 0.05, 0], [0, 0.86, 0], 'root'),
    bone('lid', [0, 0.861, -0.24], [0, 0.861, 0.24], 'barrel'),
    hinge('lid', 'x', -110, 0),
    bone('tap', [0, 0.16, 0.29], [0, 0.135, 0.36], 'barrel'),
    lathe('staves', [0, 0, 0], [0, 1, 0], prof, 'barrel', WOOD, { segments: 16 }),
    cyl('cavity', [0, 0.05, 0], [0, 0.9, 0], 0.215, 'barrel', {}, { segments: 16 }),
    cut('staves', 'cavity'),
    // stave seams: shallow grooves round the barrel
    box('seams', [0.3, 0.43, 0], [0.04, 0.9, 0.007], 'barrel', {}, { pattern: { count: 16, axis: 'y', center: [0, 0, 0] } }),
    cut('staves', 'seams'),
    ...hoops.map(([a, b], i) => cone(`hoop_${i + 1}`, [0, a, 0], [0, b, 0], rAt(a) + 0.009, rAt(b) + 0.009, 'barrel', IRON, { segments: 16 })),
    cyl('lid_head', [0, 0.861, 0], [0, 0.885, 0], 0.245, 'lid', LIGHTWOOD, { segments: 16 }),
    ...[-0.08, 0, 0.08].map((x, i) => box(`lid_seam_${i + 1}`, [x, 0.886, 0], [0.008, 0.003, 0.44], 'lid', DARKWOOD)),
    box('lid_batten', [0, 0.892, 0], [0.4, 0.014, 0.05], 'lid', DARKWOOD, { chamfer: 0.004 }),
    cyl('bung', [0, 0.43, -0.3], [0, 0.43, -0.322], 0.03, 'barrel', DARKWOOD, { segments: 10 }),
    cyl('tap_pipe', [0, 0.16, 0.282], [0, 0.16, 0.345], 0.016, 'tap', BRASS, { segments: 10 }),
    cone('tap_nozzle', [0, 0.16, 0.335], [0, 0.128, 0.36], 0.016, 0.011, 'tap', BRASS, { segments: 10 }),
    cyl('tap_key', [0, 0.172, 0.325], [0, 0.205, 0.325], 0.006, 'tap', BRASS, { segments: 8 }),
    box('tap_handle', [0, 0.208, 0.325], [0.06, 0.012, 0.012], 'tap', BRASS, { chamfer: 0.003 }),
    { op: 'gesture', kind: 'drip', from: 'tap.tail', name: 'idle', every: 1.1, color: '#c8902a' },
  ];
  base({ type: 'barrel', aliases: ['cask', 'keg', 'hogshead'], height: 0.9,
    description: 'a bulging oak barrel (0.9 m) with stave seams, four iron hoops, a bung, a hollow inside, a lid on bone lid (hinge x at the back, 0 to -110 deg) and a brass tap on bone tap; clip idle (ale drips from the tap)',
    next: "make it act: gestures hatch {bone:'lid'} (the lid pops), leak {from:{at:'barrel@0.5', offset:[0,0,0.31]}} (a holed barrel squirts), slosh {container:'barrel'}, poof. Things go INSIDE: floor y 0.05, inner radius 0.21. render clip 'idle' to see it.",
    ops,
    gestures: [
      { op: 'gesture', kind: 'hatch', bone: 'lid', name: 'lid_pop' },
      { op: 'gesture', kind: 'leak', from: { at: 'barrel@0.5', offset: [0, 0, 0.31] }, name: 'leak' },
      { op: 'gesture', kind: 'slosh', container: 'barrel', name: 'slosh' },
      { op: 'gesture', kind: 'poof', name: 'poof' },
    ] });
}

// =====================================================================================================
// SWORD (1.0 m): a knight's longsword standing on its point: diamond-section steel blade, gold crossguard, leather
// grip, gold pommel with a ruby on bone gem; clip idle (it turns slowly on its point, the ruby glints)
{
  const G = 0.74; // crossguard height
  const ops = [
    bone('root', [0, 0, 0], [0, 0.05, 0]),
    bone('sword', [0, 0, 0], [0, G, 0], 'root'),
    bone('hilt', [0, G, 0], [0, 0.945, 0], 'sword'),
    bone('gem', [0, 0.945, 0.035], [0, 0.945, 0.055], 'hilt'),
    hull('blade', [[0, 0, 0], ...[-1, 1].flatMap((s) => [[s * 0.04, 0.1, 0], [s * 0.046, G, 0]]), ...[-1, 1].flatMap((s) => [[0, 0.1, s * 0.011], [0, G, s * 0.011]])], 'sword', STEEL),
    box('fuller', [0, 0.47, 0], [0.012, 0.5, 0.0215], 'sword', look('#8d949c', 'steel')),
    box('crossguard', [0, G + 0.018, 0], [0.27, 0.036, 0.05], 'hilt', GOLD, { chamfer: 0.008 }),
    ...[-1, 1].map((s) => ball(`guard_end_${s > 0 ? 'R' : 'L'}`, [s * 0.14, G + 0.018, 0], 0.028, 'hilt', GOLD, { segments: 10 })),
    cyl('grip', [0, G + 0.03, 0], [0, 0.92, 0], 0.022, 'hilt', look('#5a3520', 'leather'), { segments: 10 }),
    ...[0.79, 0.83, 0.87, 0.91].map((y, i) => cyl(`wrap_${i + 1}`, [0, y, 0], [0, y + 0.008, 0], 0.025, 'hilt', look('#3e2414', 'leather'), { segments: 10 })),
    ball('pommel', [0, 0.945, 0], 0.038, 'hilt', GOLD, { segments: 12 }),
    ball('ruby', [0, 0.945, 0.033], 0.014, 'hilt', look('#d0203a', 'gloss', { emissive: 'self', glow: 0.4 }), { segments: 10 }),
    { op: 'gesture', kind: 'spin', bone: 'sword', axis: 'y', period: 8, name: 'idle' },
    { op: 'gesture', kind: 'sparkle', into: 'idle', at: 'gem.tail', count: 4, radius: 0.05, color: '#ff8a9a' },
  ];
  base({ type: 'sword', aliases: ['longsword', 'broadsword'], height: 1.0,
    description: "a knight's longsword (1.0 m) standing on its point: diamond-section steel blade with a fuller on bone sword, gold crossguard, leather-wrapped grip and gold pommel on bone hilt, a ruby on bone gem; clip idle (turns slowly on its point, the ruby glints)",
    next: "make it act: gestures electric_arc {from:'sword.head', to:'sword.tail'} (lightning blade), sparks {from:'sword.tail', mode:'burst'}, sparkle {at:'gem.tail'}, hover. To hold it: attach the doc to a hand socket (grip on bone hilt). render clip 'idle' to see it.",
    ops,
    gestures: [
      { op: 'gesture', kind: 'electric_arc', from: 'sword.head', to: 'sword.tail', name: 'lightning' },
      { op: 'gesture', kind: 'sparks', from: 'sword.tail', mode: 'burst', name: 'clang' },
      { op: 'gesture', kind: 'sparkle', at: 'gem.tail', name: 'sparkle' },
      { op: 'gesture', kind: 'hover', name: 'hover' },
    ] });
}

// =====================================================================================================
// SHIELD (0.7 m): a round plank shield standing on its rim: painted planks, iron rim and studs, a domed boss (bone boss)
{
  const C = 0.36, R = 0.34, T = 0.022;
  const RED = look('#b0392c', 'paint'), CREAMP = look('#e9dcc0', 'paint');
  const ops = [
    bone('root', [0, 0, 0], [0, 0.05, 0]),
    bone('shield', [0, 0, 0], [0, C, 0], 'root'),
    bone('boss', [0, C, T / 2], [0, C, T / 2 + 0.06], 'shield'),
    ...[-2, -1, 0, 1, 2].flatMap((k) => [
      box(`plank_${k + 3}`, [k * 0.136, C, 0], [0.135, 2 * R, T], 'shield', k % 2 ? CREAMP : RED),
      cyl(`plank_disc_${k + 3}`, [0, C, -T], [0, C, T], R, 'shield', {}, { segments: 28 }),
      { op: 'boolean', target: `plank_${k + 3}`, tool: `plank_disc_${k + 3}`, mode: 'intersect' },
    ]),
    torus('rim', [0, C, 0], 'z', R, 0.018, 'shield', IRON, { segments: 28 }),
    ball('stud', [0, C + R - 0.04, T / 2], 0.011, 'shield', IRON, { segments: 8, pattern: { count: 12, axis: 'z', center: [0, C, 0] } }),
    lathe('boss_dome', [0, C, T / 2], [0, C, 1], [[0, 0], [0.095, 0], [0.095, 0.01], [0.075, 0.016], [0.07, 0.035], [0.05, 0.055], [0.02, 0.064], [0, 0.065]], 'shield', STEEL, { segments: 20 }),
    box('grip_bar', [0, C, -T / 2 - 0.015], [0.3, 0.035, 0.03], 'shield', DARKWOOD, { chamfer: 0.006 }),
    { op: 'add_clip', name: 'idle', duration: 3, interp: 'smooth', keys: { shield: [[0, [0, 0, 0]], [0.75, [0, 0, 2.2]], [1.5, [0, 0, 0]], [2.25, [0, 0, -2.2]], [3, [0, 0, 0]]] } },
  ];
  base({ type: 'shield', aliases: ['round_shield', 'buckler', 'targe'], height: 0.7,
    description: 'a round plank shield (0.7 m) standing on its rim: five planks painted red and cream, an iron rim and twelve studs, a domed steel boss (bone boss at its centre), a grip bar at the back; clip idle (rocks gently on its rim)',
    next: "make it act: gestures sparks {from:'boss.tail', mode:'burst', dir:[0,0.3,1]} (a blow glances off), sparkle {at:'boss.tail'}, hover, poof. Recolour planks: edit_solid {name:'plank_1', set:{color}} (plank_1..plank_5). To carry it: attach the doc to an arm socket. render clip 'idle' to see it.",
    ops,
    gestures: [
      { op: 'gesture', kind: 'sparks', from: 'boss.tail', mode: 'burst', dir: [0, 0.3, 1], name: 'clang' },
      { op: 'gesture', kind: 'sparkle', at: 'boss.tail', name: 'sparkle' },
      { op: 'gesture', kind: 'hover', name: 'hover' },
      { op: 'gesture', kind: 'poof', name: 'poof' },
    ] });
}

// =====================================================================================================
// POTION (0.2 m): a round glass flask of glowing purple brew with a cork: glass on bone bottle, bone neck at the mouth,
// cork on bone cork (slide y); clips idle (fizzy bubbles rise off the brew and out of the mouth) and pop (the cork pops and drops back)
{
  const out = [[0, 0], [0.045, 0], [0.07, 0.028], [0.079, 0.068], [0.071, 0.108], [0.04, 0.132], [0.022, 0.142], [0.022, 0.18], [0.028, 0.184], [0.028, 0.19], [0, 0.19]];
  const inn = [[0, 0.006], [0.04, 0.006], [0.064, 0.03], [0.073, 0.068], [0.065, 0.105], [0.036, 0.128], [0.017, 0.14], [0.017, 0.2], [0, 0.2]];
  const liq = [[0, 0.007], [0.039, 0.007], [0.0625, 0.03], [0.072, 0.068], [0.07, 0.092], [0, 0.092]];
  const ops = [
    bone('root', [0, 0, 0], [0, 0.02, 0]),
    bone('bottle', [0, 0.02, 0], [0, 0.14, 0], 'root'),
    bone('neck', [0, 0.14, 0], [0, 0.19, 0], 'bottle'),
    bone('cork', [0, 0.19, 0], [0, 0.215, 0], 'neck'),
    { op: 'set_joint', bone: 'cork', type: 'slide', axis: 'y', min: 0, max: 0.08 },
    lathe('glass', [0, 0, 0], [0, 1, 0], out, 'bottle', look('#d8f0f4', 'gloss', { opacity: 0.32 }), { segments: 20 }),
    lathe('glass_in', [0, 0, 0], [0, 1, 0], inn, 'bottle', {}, { segments: 20 }),
    cut('glass', 'glass_in'),
    lathe('brew', [0, 0, 0], [0, 1, 0], liq, 'bottle', look('#b347ff', 'gloss', { emissive: 'self', glow: 0.7 }), { segments: 20 }),
    cyl('neck_ring', [0, 0.17, 0], [0, 0.176, 0], 0.0245, 'bottle', GOLD, { segments: 16 }),
    cyl('cork_plug', [0, 0.165, 0], [0, 0.1905, 0], 0.0165, 'cork', look('#b98a5a', 'wood'), { segments: 10 }),
    cone('cork_top', [0, 0.1905, 0], [0, 0.208, 0], 0.024, 0.02, 'cork', look('#b98a5a', 'wood'), { segments: 10 }),
    { op: 'gesture', kind: 'bubbles', name: 'idle', from: [0, 0.094, 0], rise: 0.13, every: 0.45, burst: 3, size: 0.005, color: '#f0c8ff', duration: 3, loop: true },
    { op: 'add_clip', name: 'pop', duration: 2, keys: { cork: [[0, 0], [0.35, 0], [0.42, 0.075], [0.6, 0.08], [0.85, 0.0], [0.9, 0.006], [0.95, 0], [2, 0]] } },
  ];
  base({ type: 'potion', aliases: ['potion_bottle', 'elixir', 'philter'], height: 0.2,
    description: 'a round glass potion flask (0.2 m) of glowing purple brew with a gold neck ring and a cork: glass and brew on bone bottle, bone neck at the mouth, cork on bone cork (slide y 0..0.08); clips idle (bubbles rise in the brew) and pop (the cork pops up and drops back)',
    next: "make it act: gestures sparkle {at:'neck.tail'}, smoke {from:'neck.tail', color:'#b06cff'} (fumes), slosh {container:'bottle', color:'#b347ff'}, poof. Recolour the brew: edit_solid {name:'brew', set:{color, emissive:'self'}}. render clip 'idle' or 'pop'.",
    ops,
    gestures: [
      { op: 'gesture', kind: 'sparkle', at: 'neck.tail', name: 'sparkle' },
      { op: 'gesture', kind: 'smoke', from: 'neck.tail', color: '#b06cff', name: 'fumes' },
      { op: 'gesture', kind: 'slosh', container: 'bottle', color: '#b347ff', name: 'slosh' },
      { op: 'gesture', kind: 'poof', name: 'poof' },
    ] });
}

// =====================================================================================================
// BOOK (0.25 m long, lying flat): a leather-bound spellbook: back cover, spine and pages on bone book, the front cover on
// bone cover (hinge z along the spine, opens 0..170), one page on bone page (hinge z, flips once the cover is open)
{
  const L = 0.25, X0 = -0.094, X1 = 0.09, PT = 0.04, CT = 0.008;
  const LEATHER = look('#7a2e2a', 'leather');
  const ops = [
    bone('root', [0, 0, 0], [0, 0.02, 0]),
    bone('book', [0, 0, 0], [0, PT, 0], 'root'),
    bone('cover', [X0, PT + 0.002, 0], [X1, PT + 0.002, 0], 'book'),
    hinge('cover', 'z', 0, 170),
    bone('page', [X0 + 0.012, PT, 0], [X1 - 0.006, PT, 0], 'book'),
    { op: 'set_joint', bone: 'page', type: 'hinge', axis: 'z', min: 0, max: 160, interlock: { cover: 170 } },
    box('back_cover', [(X0 + X1) / 2, CT / 2, 0], [X1 - X0, CT, L], 'book', LEATHER, { chamfer: 0.002 }),
    box('spine', [X0 + 0.006, PT / 2, 0], [0.012, PT, L], 'book', LEATHER, { chamfer: 0.002 }),
    box('pages', [(X0 + 0.012 + X1 - 0.004) / 2, (CT + PT) / 2, 0], [X1 - 0.004 - X0 - 0.012, PT - CT, L - 0.012], 'book', look('#f1e6c8', 'matte')),
    ...[-1, 1].map((s) => box(`page_edge_${s > 0 ? 'F' : 'B'}`, [(X0 + X1) / 2 + 0.004, (CT + PT) / 2, s * (L / 2 - 0.0062)], [X1 - X0 - 0.02, 0.003, 0.0006], 'book', look('#d8c9a0', 'matte'))),
    box('flip_page', [(X0 + 0.012 + X1 - 0.006) / 2, PT + 0.001, 0], [X1 - 0.006 - X0 - 0.012, 0.002, L - 0.016], 'page', look('#f7eed6', 'matte')),
    box('front_cover', [(X0 + X1) / 2, PT + 0.002 + CT / 2, 0], [X1 - X0, CT, L], 'cover', LEATHER, { chamfer: 0.002 }),
    ...[-1, 1].flatMap((sz) => [box(`corner_${sz > 0 ? 'F' : 'B'}`, [X1 - 0.016, PT + 0.002 + CT + 0.0015, sz * (L / 2 - 0.016)], [0.03, 0.003, 0.03], 'cover', GOLD)]),
    box('title_plate', [(X0 + X1) / 2 + 0.005, PT + 0.002 + CT + 0.0015, 0], [0.11, 0.003, 0.15], 'cover', look('#5a1f1c', 'leather')),
    ball('cover_gem', [(X0 + X1) / 2 + 0.005, PT + 0.002 + CT + 0.003, 0], 0.016, 'cover', look('#3fb8ff', 'gloss', { emissive: 'self', glow: 0.6 }), { segments: 10 }),
    box('cover_gem_cut', [(X0 + X1) / 2 + 0.005, PT + 0.002 + CT - 0.02, 0], [0.04, 0.04, 0.04], 'cover', {}),
    cut('cover_gem', 'cover_gem_cut'),
    { op: 'add_clip', name: 'open', duration: 5, interp: 'smooth', keys: { cover: [[0, 0], [0.3, 0], [1.1, 170], [3.9, 170], [4.7, 0], [5, 0]], page: [[0, 0], [1.4, 0], [2.2, 158], [2.9, 158], [3.5, 0], [5, 0]] } },
  ];
  base({ type: 'book', aliases: ['tome', 'spellbook', 'grimoire'], height: 0.05,
    description: 'a leather-bound spellbook lying flat (0.25 m long, 0.18 wide, 0.05 thick) with gold corners and a glowing blue gem: back cover, spine and pages on bone book, front cover on bone cover (hinge z along the spine, 0..170 deg), one page on bone page (hinge z, flips when the cover is open); clip open (opens, a page turns and back, closes; loops)',
    next: "make it act: gestures hatch {bone:'cover', angle:170} (it flips open and shut), sparkle {at:{at:'cover.mid', offset:[0.005,0.015,0]}}, hover (a floating spellbook), dust_motes {beam:true}. render clip 'open' to see it.",
    ops,
    gestures: [
      { op: 'gesture', kind: 'hatch', bone: 'cover', angle: 170, name: 'flip' },
      { op: 'gesture', kind: 'sparkle', at: { at: 'cover.mid', offset: [0.005, 0.015, 0] }, name: 'sparkle' },
      { op: 'gesture', kind: 'hover', name: 'hover' },
      { op: 'gesture', kind: 'dust_motes', beam: true, name: 'motes' },
    ] });
}

// =====================================================================================================
// TORCH (0.6 m): a pitch torch in a wrought-iron tripod stand: the stick and tarred head on bone torch; clip burn
{
  const ops = [
    bone('root', [0, 0, 0], [0, 0.05, 0]),
    bone('stand', [0, 0.05, 0], [0, 0.36, 0], 'root'),
    bone('torch', [0, 0.362, 0], [0, 0.545, 0], 'stand'),
    ...[90, 210, 330].flatMap((a, i) => { const c = Math.cos(a * Math.PI / 180), s = Math.sin(a * Math.PI / 180); return [
      cyl(`leg_${i + 1}`, [c * 0.012, 0.16, s * 0.012], [c * 0.15, 0.02, s * 0.15], 0.011, 'stand', IRON, { segments: 8 }),
      ball(`foot_${i + 1}`, [c * 0.155, 0.02, s * 0.155], 0.02, 'stand', IRON, { segments: 10 }),
    ]; }),
    cyl('collar', [0, 0.14, 0], [0, 0.175, 0], 0.024, 'stand', DARKIRON, { segments: 10 }),
    cyl('rod', [0, 0.14, 0], [0, 0.36, 0], 0.013, 'stand', IRON, { segments: 8 }),
    lathe('cup', [0, 0, 0], [0, 1, 0], [[0, 0.355], [0.03, 0.355], [0.054, 0.445], [0.047, 0.445], [0.025, 0.362], [0, 0.362]], 'stand', IRON, { segments: 12 }),
    ...[0, 90, 180, 270].map((a, i) => { const c = Math.cos(a * Math.PI / 180), s = Math.sin(a * Math.PI / 180); return cone(`prong_${i + 1}`, [c * 0.05, 0.44, s * 0.05], [c * 0.062, 0.475, s * 0.062], 0.007, 0.002, 'stand', IRON, { segments: 6 }); }),
    cyl('stick', [0, 0.362, 0], [0, 0.5, 0], 0.02, 'torch', LIGHTWOOD, { segments: 10 }),
    cyl('pitch_head', [0, 0.47, 0], [0, 0.545, 0], 0.033, 'torch', look('#3a2a1e', 'cloth'), { segments: 10 }),
    ...[0.478, 0.518].map((y, i) => cyl(`wrap_${i + 1}`, [0, y, 0], [0, y + 0.012, 0], 0.036, 'torch', look('#6b4a2e', 'cloth'), { segments: 10 })),
    { op: 'gesture', kind: 'flame', name: 'burn', size: 0.036, height: 0.13 },
    { op: 'gesture', kind: 'embers', into: 'burn', area: 0.03 },
  ];
  base({ type: 'torch', aliases: ['brand', 'pitch_torch', 'firebrand'], height: 0.6,
    description: 'a burning pitch torch (0.6 m) in a wrought-iron tripod stand with a prong cup: the stick and tarred cloth head on bone torch (the flame sits on its tip); clip burn (a wild flame with embers floating up)',
    next: "make it act: gestures smoke {from:'torch.tail'}, sparks {from:'torch.tail', mode:'crackle'}, flame {color:'#4cff6a', name:'witchfire'} (a green torch), embers. To carry it: the torch bone can go to a hand socket. render clip 'burn' to see it.",
    ops,
    gestures: [
      { op: 'gesture', kind: 'smoke', from: 'torch.tail', name: 'smoke' },
      { op: 'gesture', kind: 'sparks', from: 'torch.tail', mode: 'crackle', name: 'crackle' },
      { op: 'gesture', kind: 'flame', color: '#4cff6a', name: 'witchfire' },
      { op: 'gesture', kind: 'embers', name: 'embers' },
    ] });
}

// =====================================================================================================
// LAMP (0.5 m): a table lamp: mustard ceramic base, brass harp, a glowing bulb on bone bulb, a fabric shade, a pull
// chain on bone chain; clip idle (the chain swings, the light glows softly)
{
  const ops = [
    bone('root', [0, 0, 0], [0, 0.05, 0]),
    bone('lamp', [0, 0.05, 0], [0, 0.36, 0], 'root'),
    bone('bulb', [0, 0.3605, 0], [0, 0.43, 0], 'lamp'),
    bone('chain', [0.0215, 0.345, 0], [0.0215, 0.25, 0], 'lamp'),
    lathe('lamp_base', [0, 0, 0], [0, 1, 0], [[0, 0], [0.1, 0], [0.1, 0.018], [0.07, 0.035], [0.088, 0.12], [0.065, 0.195], [0.028, 0.222], [0.02, 0.232], [0, 0.232]], 'lamp', look('#d9a441', 'ceramic'), { segments: 20 }),
    cyl('stem', [0, 0.23, 0], [0, 0.33, 0], 0.011, 'lamp', BRASS, { segments: 10 }),
    cyl('socket', [0, 0.32, 0], [0, 0.36, 0], 0.02, 'lamp', BRASS, { segments: 12 }),
    ...tube('harp', [[-0.02, 0.33, 0], [-0.055, 0.34, 0], [-0.055, 0.44, 0], [0.055, 0.44, 0], [0.055, 0.34, 0], [0.02, 0.33, 0]], 0.0035, 'lamp', BRASS),
    ...[0, 120, 240].map((a, i) => { const c = Math.cos(a * Math.PI / 180), s = Math.sin(a * Math.PI / 180); return cyl(`spider_${i + 1}`, [0, 0.44, 0], [c * 0.1, 0.476, s * 0.1], 0.003, 'lamp', BRASS, { segments: 6 }); }),
    ball('finial', [0, 0.452, 0], 0.012, 'lamp', BRASS, { segments: 10 }),
    lathe('shade', [0, 0, 0], [0, 1, 0], [[0.175, 0.29], [0.103, 0.482], [0.096, 0.482], [0.168, 0.29]], 'lamp', look('#f2e2b8', 'cloth', { emissive: '#ffd98a', glow: 0.35 }), { segments: 20 }),
    ...[[0.29, 0.176], [0.475, 0.106]].map(([y, r], i) => torus(`shade_trim_${i + 1}`, [0, y, 0], 'y', r, 0.005, 'lamp', look('#b5563a', 'cloth'), { segments: 20 })),
    ball('bulb_glass', [0, 0.396, 0], 0.035, 'bulb', look('#fff4cc', 'glow', { emissive: '#fff1c0', glow: 1.4 }), { segments: 14 }),
    cyl('chain_links', [0.0215, 0.345, 0], [0.0215, 0.262, 0], 0.0018, 'chain', BRASS, { segments: 6 }),
    ball('chain_bead', [0.0215, 0.256, 0], 0.007, 'chain', BRASS, { segments: 8 }),
    { op: 'add_clip', name: 'idle', duration: 3, interp: 'smooth', keys: { chain: [[0, [0, 0, 0]], [0.75, [9, 0, 4]], [1.5, [0, 0, 0]], [2.25, [-9, 0, -4]], [3, [0, 0, 0]]] } },
    { op: 'gesture', kind: 'blinker', into: 'idle', lights: ['bulb'], pattern: 'pulse', rate: 0.333, color: '#ffd98a' },
  ];
  base({ type: 'lamp', aliases: ['table_lamp', 'bedside_lamp', 'reading_lamp'], height: 0.5,
    description: 'a table lamp (0.5 m): mustard ceramic base, brass stem and harp, a glowing bulb on bone bulb, a cream fabric shade with rust trim, a brass pull chain on bone chain; clip idle (the chain swings, the light pulses softly)',
    next: "make it act: gestures blinker {lights:['bulb'], pattern:'blink', rate:4} (a flickering bulb), sparks {from:'bulb.head', mode:'crackle', color:'#7fd4ff'} (it shorts), dust_motes {beam:true}, fireflies {at:'bulb.tail', radius:0.2} (moths). render clip 'idle' to see it.",
    ops,
    gestures: [
      { op: 'gesture', kind: 'blinker', lights: ['bulb'], pattern: 'blink', rate: 4, name: 'flicker' },
      { op: 'gesture', kind: 'sparks', from: 'bulb.head', mode: 'crackle', color: '#7fd4ff', name: 'short' },
      { op: 'gesture', kind: 'dust_motes', beam: true, name: 'motes' },
      { op: 'gesture', kind: 'fireflies', at: 'bulb.tail', radius: 0.2, name: 'moths' },
    ] });
}

// =====================================================================================================
// CLOCK (0.4 m): an arched wooden mantel clock: face with hour ticks, hour_hand and minute_hand (hinge z, showing
// 10:10), a pendulum (bone pendulum, hinge z) behind a glass door (bone door, hinge y); clips tick and time_flies
{
  const FC = [0, 0.27, 0]; // face centre (x, y)
  const arch = [[-0.13, 0], [0.13, 0], [0.13, 0.23], ...Array.from({ length: 11 }, (_, i) => { const a = ((i + 1) / 12) * Math.PI; return [0.13 * Math.cos(a), 0.23 + 0.13 * Math.sin(a)]; }), [-0.13, 0.23]];
  const hand = (deg, L) => [FC[0] - Math.sin(deg * Math.PI / 180) * L, FC[1] + Math.cos(deg * Math.PI / 180) * L];
  const minuteKeys = Array.from({ length: 49 }, (_, i) => [r3(i * 0.25), -90 * i]);
  const hourKeys = Array.from({ length: 13 }, (_, i) => [i, -30 * i]);
  const swing = (period, D) => Array.from({ length: Math.round(D / (period / 2)) + 1 }, (_, i) => [r3(i * period / 2), i % 2 ? -9 : 9]);
  const ops = [
    bone('root', [0, 0, 0], [0, 0.04, 0]),
    bone('case', [0, 0.04, 0], [0, 0.27, 0], 'root'),
    bone('hour_hand', [0, 0.27, 0.0775], [...hand(60, 0.055), 0.0775], 'case'),
    bone('minute_hand', [0, 0.27, 0.0805], [...hand(-60, 0.08), 0.0805], 'case'),
    { op: 'set_joint', bone: 'hour_hand', type: 'hinge', axis: 'z', min: -100000, max: 100000 },
    { op: 'set_joint', bone: 'minute_hand', type: 'hinge', axis: 'z', min: -100000, max: 100000 },
    bone('pendulum', [0, 0.155, 0.05], [0, 0.095, 0.05], 'case'),
    hinge('pendulum', 'z', -15, 15),
    bone('door', [-0.08, 0.11, 0.073], [0.08, 0.11, 0.073], 'case'),
    hinge('door', 'y', -110, 0),
    box('plinth', [0, 0.02, 0], [0.32, 0.04, 0.17], 'case', DARKWOOD, { chamfer: 0.008 }),
    slab('case_body', [0, 0.04, 0], arch, 0.14, 'case', WOOD),
    box('recess', [0, 0.11, 0.06], [0.15, 0.09, 0.04], 'case', {}),
    cut('case_body', 'recess'),
    box('recess_back', [0, 0.11, 0.042], [0.15, 0.09, 0.004], 'case', look('#2a1d12', 'wood')),
    cyl('face', [FC[0], FC[1], 0.069], [FC[0], FC[1], 0.075], 0.1, 'case', look('#f6f0e2', 'ceramic'), { segments: 28 }),
    torus('bezel', [FC[0], FC[1], 0.075], 'z', 0.1, 0.008, 'case', BRASS, { segments: 28 }),
    box('hour_tick', [FC[0], FC[1] + 0.082, 0.0762], [0.007, 0.018, 0.003], 'case', look('#2b2b2b', 'paint'), { pattern: { count: 12, axis: 'z', center: [FC[0], FC[1], 0.0762] } }),
    cyl('hand_cap', [FC[0], FC[1], 0.075], [FC[0], FC[1], 0.0845], 0.007, 'case', BRASS, { segments: 10 }),
    box('hour_blade', [...hand(60, 0.027), 0.0785], [0.012, 0.058, 0.003], 'hour_hand', look('#1e1e22', 'metal'), { rotation: [0, 0, 60] }),
    box('minute_blade', [...hand(-60, 0.039), 0.0815], [0.008, 0.086, 0.003], 'minute_hand', look('#1e1e22', 'metal'), { rotation: [0, 0, -60] }),
    cyl('pendulum_rod', [0, 0.155, 0.05], [0, 0.095, 0.05], 0.003, 'pendulum', BRASS, { segments: 6 }),
    cyl('pendulum_bob', [0, 0.095, 0.045], [0, 0.095, 0.055], 0.018, 'pendulum', GOLD, { segments: 16 }),
    box('door_frame', [0, 0.11, 0.0735], [0.16, 0.1, 0.007], 'door', BRASS),
    box('door_hole', [0, 0.11, 0.0735], [0.136, 0.076, 0.02], 'door', {}),
    cut('door_frame', 'door_hole'),
    box('door_glass', [0, 0.11, 0.0735], [0.138, 0.078, 0.003], 'door', look('#cfe8f0', 'gloss', { opacity: 0.25 })),
    ball('finial', [0, 0.405, 0], 0.016, 'case', BRASS, { segments: 10 }),
    { op: 'add_clip', name: 'tick', duration: 2, interp: 'ease', keys: { pendulum: swing(2, 2) } },
    { op: 'add_clip', name: 'time_flies', duration: 12, keys: { minute_hand: minuteKeys, hour_hand: hourKeys, pendulum: swing(0.5, 12) } },
  ];
  base({ type: 'clock', aliases: ['mantel_clock', 'mantle_clock', 'timepiece'], height: 0.4,
    description: 'an arched wooden mantel clock (0.4 m): cream face with hour ticks and a brass bezel, hands on bones hour_hand and minute_hand (hinge z, set at 10:10; negative = clockwise), a pendulum on bone pendulum (hinge z) behind a brass-framed glass door on bone door (hinge y, 0 to -110); clips tick (the pendulum swings, loops) and time_flies (the hands race round, 12 s loop)',
    next: "make it act: gestures hatch {bone:'door'} (the door opens), spin {bone:'minute_hand', axis:'z', period:2, reverse:true}, gauge_flicker {needle:'minute_hand'} (the hand jitters), dust_motes. render clip 'tick' or 'time_flies'.",
    ops,
    gestures: [
      { op: 'gesture', kind: 'hatch', bone: 'door', name: 'door' },
      { op: 'gesture', kind: 'spin', bone: 'minute_hand', axis: 'z', period: 2, reverse: true, name: 'spin_hand' },
      { op: 'gesture', kind: 'gauge_flicker', needle: 'minute_hand', name: 'jitter' },
      { op: 'gesture', kind: 'dust_motes', name: 'motes' },
    ] });
}

// =====================================================================================================
// CAULDRON (0.6 m): a fat iron witch's cauldron on three stubby legs over a log fire: pot on bone cauldron (head = the
// inside floor, tail = the rim), logs on bone logs; clip brew (green brew boils, a small fire licks underneath)
{
  const outer = [[0, 0.1], [0.12, 0.1], [0.21, 0.14], [0.265, 0.22], [0.275, 0.3], [0.255, 0.39], [0.22, 0.45], [0.215, 0.468], [0.25, 0.48], [0.255, 0.5], [0.205, 0.5], [0, 0.5]];
  const inner = [[0, 0.13], [0.12, 0.13], [0.195, 0.165], [0.245, 0.23], [0.255, 0.3], [0.235, 0.385], [0.199, 0.44], [0.196, 0.53], [0, 0.53]];
  const CIRON = look('#3c3f46', 'iron');
  const ops = [
    bone('root', [0, 0, 0], [0, 0.05, 0]),
    bone('cauldron', [0, 0.13, 0], [0, 0.49, 0], 'root'),
    bone('logs', [0, 0, 0], [0, 0.06, 0], 'root'),
    lathe('pot', [0, 0, 0], [0, 1, 0], outer, 'cauldron', CIRON, { segments: 20 }),
    lathe('pot_inside', [0, 0, 0], [0, 1, 0], inner, 'cauldron', {}, { segments: 20 }),
    cut('pot', 'pot_inside'),
    ...[0, 120, 240].map((a, i) => { const c = Math.cos(a * Math.PI / 180), s = Math.sin(a * Math.PI / 180); return cone(`leg_${i + 1}`, [c * 0.16, 0.135, s * 0.16], [c * 0.2, 0, s * 0.2], 0.036, 0.024, 'cauldron', CIRON, { segments: 8 }); }),
    ...[-1, 1].flatMap((s) => [
      box(`lug_${s > 0 ? 'R' : 'L'}`, [s * 0.245, 0.43, 0], [0.04, 0.045, 0.045], 'cauldron', CIRON, { chamfer: 0.006 }),
      torus(`ring_${s > 0 ? 'R' : 'L'}`, [s * 0.28, 0.398, 0], 'z', 0.03, 0.008, 'cauldron', CIRON, { segments: 14 }),
    ]),
    ...[60, 180, 300].map((a, i) => { const c = Math.cos(a * Math.PI / 180), s = Math.sin(a * Math.PI / 180); return cyl(`log_${i + 1}`, [c * 0.02, 0.03, s * 0.02], [c * 0.27, 0.03, s * 0.27], 0.03, 'logs', i % 2 ? DARKWOOD : WOOD, { segments: 8 }); }),
    cyl('embers', [0, 0, 0], [0, 0.014, 0], 0.12, 'logs', look('#3a1d0e', 'stone', { emissive: '#c0401a', glow: 0.6 }), { segments: 12 }),
    { op: 'gesture', kind: 'boil', name: 'brew', pot: 'cauldron', lid: 'none', at: [0, 0.42, 0], radius: 0.2, color: '#7bd13a', steamColor: '#c8f59a' },
    { op: 'gesture', kind: 'flame', into: 'brew', size: 0.045, height: 0.07 },
  ];
  base({ type: 'cauldron', aliases: ['witch_cauldron', 'witches_cauldron'], height: 0.5,
    description: "a fat iron witch's cauldron (0.5 m) on three stubby legs over a log fire, with side lugs and rings: hollow pot on bone cauldron (head = inside floor y 0.13, tail = rim), logs and embers on bone logs; clip brew (green brew boils with bubbles and steam, a small fire licks underneath)",
    next: "make it act: gestures boil {pot:'cauldron', heat:'goop', at:[0,0.42,0], radius:0.2} (thick lava/porridge), smoke {from:'cauldron.tail', color:'#7bd13a'}, sparkle {at:'cauldron.tail'}, embers (from the logs). render clip 'brew' to see it.",
    ops,
    gestures: [
      { op: 'gesture', kind: 'boil', pot: 'cauldron', heat: 'goop', at: [0, 0.42, 0], radius: 0.2, name: 'goop' },
      { op: 'gesture', kind: 'smoke', from: 'cauldron.tail', color: '#7bd13a', name: 'fumes' },
      { op: 'gesture', kind: 'sparkle', at: 'cauldron.tail', name: 'sparkle' },
      { op: 'gesture', kind: 'embers', name: 'embers' },
    ] });
}

// =====================================================================================================
// BELL (0.5 m): a bronze bell hung on an iron axle in a little wooden A-frame: bell on bone bell (hinge x), clapper on
// bone clapper (hinge x); clip ring (the bell swings, the clapper lags)
{
  const BRONZE = look('#c9962f', 'gold');
  const AY = 0.46; // axle height
  const outer = [[0, 0], [0.045, 0], [0.06, 0.015], [0.068, 0.07], [0.078, 0.12], [0.1, 0.16], [0.118, 0.183], [0.122, 0.195], [0, 0.195]];
  const inner = [[0, 0.015], [0.044, 0.015], [0.053, 0.03], [0.058, 0.07], [0.068, 0.12], [0.088, 0.16], [0.104, 0.183], [0.106, 0.21], [0, 0.21]];
  const ops = [
    bone('root', [0, 0, 0], [0, 0.05, 0]),
    bone('frame', [0, 0.05, 0], [0, AY, 0], 'root'),
    bone('bell', [0, AY, 0], [0, 0.22, 0], 'frame'),
    hinge('bell', 'x', -45, 45),
    bone('clapper', [0, 0.385, 0], [0, 0.23, 0], 'bell'),
    hinge('clapper', 'x', -24, 24),
    ...[-1, 1].flatMap((s) => { const n = s > 0 ? 'R' : 'L'; return [
      box(`foot_${n}`, [s * 0.18, 0.0175, 0], [0.06, 0.035, 0.27], 'frame', DARKWOOD, { chamfer: 0.006 }),
      box(`post_${n}`, [s * 0.18, 0.285, 0], [0.045, 0.5, 0.045], 'frame', WOOD, { chamfer: 0.005 }),
      ...[-1, 1].map((z) => cyl(`brace_${n}${z > 0 ? 'F' : 'B'}`, [s * 0.18, 0.035, z * 0.1], [s * 0.18, 0.2, z * 0.018], 0.012, 'frame', WOOD, { segments: 8 })),
    ]; }),
    box('crossbeam', [0, 0.555, 0], [0.46, 0.04, 0.065], 'frame', DARKWOOD, { chamfer: 0.006 }),
    hull('ridge', [[-0.24, 0.575, -0.04], [0.24, 0.575, -0.04], [-0.24, 0.575, 0.04], [0.24, 0.575, 0.04], [-0.24, 0.6, 0], [0.24, 0.6, 0]], 'frame', look('#9c3b2c', 'wood')),
    cyl('axle', [-0.2, AY, 0], [0.2, AY, 0], 0.02, 'frame', IRON, { segments: 12 }),
    ...[-1, 1].map((s) => torus(`strap_${s > 0 ? 'R' : 'L'}`, [s * 0.032, AY, 0], 'x', 0.0265, 0.005, 'bell', IRON, { segments: 14 })),
    box('yoke', [0, 0.416, 0], [0.09, 0.034, 0.05], 'bell', DARKWOOD, { chamfer: 0.005 }),
    lathe('bell_body', [0, 0.4, 0], [0, -1, 0], outer, 'bell', BRONZE, { segments: 20 }),
    lathe('bell_hollow', [0, 0.4, 0], [0, -1, 0], inner, 'bell', {}, { segments: 20 }),
    cut('bell_body', 'bell_hollow'),
    torus('bell_band', [0, 0.29, 0], 'y', 0.073, 0.005, 'bell', BRONZE, { segments: 20 }),
    cyl('clapper_rod', [0, 0.385, 0], [0, 0.25, 0], 0.006, 'clapper', IRON, { segments: 6 }),
    ball('clapper_ball', [0, 0.24, 0], 0.022, 'clapper', IRON, { segments: 10 }),
    { op: 'add_clip', name: 'ring', duration: 2, interp: 'smooth', keys: { bell: [[0, 0], [0.5, 30], [1, 0], [1.5, -30], [2, 0]], clapper: [[0, 0], [0.45, -12], [0.62, -16], [1, 0], [1.45, 12], [1.62, 16], [2, 0]] } },
  ];
  base({ type: 'bell', aliases: ['church_bell', 'temple_bell', 'bell_frame'], height: 0.6,
    description: 'a bronze bell (0.5 m frame, 0.6 m to the ridge) hung on an iron axle in a little wooden A-frame with a red ridge cap: bell on bone bell (hinge x, -45..45), clapper on bone clapper (hinge x, -24..24); clip ring (the bell swings to and fro, the clapper lags behind)',
    next: "make it act: gestures sparkle {at:'bell.tail'}, confetti {from:'bell.tail'} (celebration), dust_motes {beam:true}, poof. render clip 'ring' to see it.",
    ops,
    gestures: [
      { op: 'gesture', kind: 'sparkle', at: 'bell.tail', name: 'sparkle' },
      { op: 'gesture', kind: 'confetti', from: 'bell.tail', name: 'confetti' },
      { op: 'gesture', kind: 'dust_motes', beam: true, name: 'motes' },
      { op: 'gesture', kind: 'poof', name: 'poof' },
    ] });
}

// =====================================================================================================
// SIGNPOST (1.8 m): a wooden crossroads signpost: three arrow boards, a capped post, and a painted sign swinging from an
// arm on bone sign (hinge x); clip idle (the hanging sign creaks to and fro)
{
  const arrowP = [[-0.04, -0.075], [0.45, -0.075], [0.56, 0], [0.45, 0.075], [-0.04, 0.075]];
  const bar = (y0, y1, x1) => [[0.06, y0], [x1, y0], [x1, y1], [0.06, y1]];
  const arrows = [[1.57, 0, '#c9a46a'], [1.39, 150, '#b88f55'], [1.21, -40, '#c9a46a']];
  const INK = look('#4a2f17', 'paint');
  const ops = [
    bone('root', [0, 0, 0], [0, 0.1, 0]),
    bone('post', [0, 0.1, 0], [0, 1.72, 0], 'root'),
    bone('sign', [0.3, 0.98, 0], [0.3, 0.78, 0], 'post'),
    hinge('sign', 'x', -25, 25),
    box('foot_x', [0, 0.03, 0], [0.42, 0.06, 0.09], 'root', DARKWOOD, { chamfer: 0.008 }),
    box('foot_z', [0, 0.03, 0], [0.09, 0.06, 0.42], 'root', DARKWOOD, { chamfer: 0.008 }),
    box('post_beam', [0, 0.86 + 0.03, 0], [0.1, 1.66, 0.1], 'post', WOOD, { chamfer: 0.01 }),
    hull('post_cap', [...[-1, 1].flatMap((a) => [-1, 1].map((b) => [a * 0.07, 1.72, b * 0.07])), [0, 1.8, 0]], 'post', look('#9c3b2c', 'wood')),
    ...arrows.flatMap(([y, yaw, c], i) => [
      slab(`arrow_${i + 1}`, [0, y, 0], arrowP, 0.025, 'post', look(c, 'wood'), { rotation: [0, yaw, 0] }),
      slab(`arrow_${i + 1}_text_a`, [0, y, 0], bar(0.018, 0.038, 0.38), 0.029, 'post', INK, { rotation: [0, yaw, 0] }),
      slab(`arrow_${i + 1}_text_b`, [0, y, 0], bar(-0.038, -0.018, 0.3), 0.029, 'post', INK, { rotation: [0, yaw, 0] }),
    ]),
    box('arm', [0.275, 1.0, 0], [0.45, 0.04, 0.045], 'post', DARKWOOD, { chamfer: 0.005 }),
    cyl('arm_brace', [0.05, 0.9, 0], [0.12, 0.982, 0], 0.012, 'post', DARKWOOD, { segments: 8 }),
    ...[0.16, 0.44].map((x, i) => cyl(`chain_${i + 1}`, [x, 0.955, 0], [x, 0.98, 0], 0.004, 'sign', IRON, { segments: 6 })),
    box('sign_board', [0.3, 0.86, 0], [0.34, 0.2, 0.03], 'sign', look('#2f5d8a', 'paint'), { chamfer: 0.004 }),
    cyl('sign_emblem', [0.3, 0.86, -0.0175], [0.3, 0.86, 0.0175], 0.06, 'sign', GOLD, { segments: 16 }),
    { op: 'add_clip', name: 'idle', duration: 3.5, interp: 'smooth', keys: { sign: [[0, 0], [0.9, 12], [1.75, 0], [2.6, -10], [3.5, 0]] } },
  ];
  base({ type: 'signpost', aliases: ['sign_post', 'fingerpost', 'guidepost', 'waymarker'], height: 1.8,
    description: 'a wooden crossroads signpost (1.8 m): a capped post on crossed feet with three arrow boards pointing different ways, and a blue painted sign with a gold emblem hanging on chains from an arm (bone sign, hinge x); clip idle (the hanging sign creaks to and fro)',
    next: "make it act: gestures flag {pole:'post'} (a pennant on top), fireflies {at:'post.mid', radius:0.6}, falling_leaves {from:[0,2.2,0]}, poof. Turn an arrow: edit_solid {name:'arrow_1', set:{rotation:[0,yaw,0]}} (and its _text_a/_text_b). render clip 'idle' to see it.",
    ops,
    gestures: [
      { op: 'gesture', kind: 'flag', pole: 'post', name: 'pennant' },
      { op: 'gesture', kind: 'fireflies', at: 'post.mid', radius: 0.6, name: 'fireflies' },
      { op: 'gesture', kind: 'falling_leaves', from: [0, 2.2, 0], name: 'leaves' },
      { op: 'gesture', kind: 'poof', name: 'poof' },
    ] });
}

// =====================================================================================================
// MAILBOX (1.2 m): a rural mailbox on a wooden post: arched tin box (hollow) on bone mailbox, a door on bone door (hinge
// x at the bottom front, 0..100 opens), a red flag on bone flag (hinge x, 0..90 raises); clip mail
{
  const archP = (w, h, r, n = 12) => [[-w, 0], [w, 0], [w, h], ...Array.from({ length: n - 1 }, (_, i) => { const a = ((i + 1) / n) * Math.PI; return [r * Math.cos(a), h + r * Math.sin(a)]; }), [-w, h]];
  const W = 0.12, Hr = 0.12, Y0 = 0.9705, Z = 0.25, FX = W + 0.012;
  const archIn = archP(W - 0.007, Hr, W - 0.007).map(([x, y]) => [x, y + 0.007]);
  const BLUE = look('#3d6fb6', 'paint'), RED = look('#d23a2c', 'paint');
  const ops = [
    bone('root', [0, 0, 0], [0, 0.1, 0]),
    bone('post', [0, 0.1, 0], [0, 0.9405, 0], 'root'),
    bone('mailbox', [0, Y0, 0], [0, Y0 + Hr + W, 0], 'post'),
    bone('door', [0, Y0, Z + 0.005], [0, Y0 + Hr + W, Z + 0.005], 'mailbox'),
    hinge('door', 'x', 0, 100),
    bone('flag', [FX, Y0 + 0.07, 0.08], [FX, Y0 + 0.07, -0.17], 'mailbox'),
    hinge('flag', 'x', 0, 90),
    box('footing', [0, 0.03, 0], [0.2, 0.06, 0.2], 'root', look('#8f8a80', 'stone'), { chamfer: 0.01 }),
    box('post_beam', [0, 0.5, 0], [0.09, 0.88, 0.09], 'post', WOOD, { chamfer: 0.008 }),
    box('shelf', [0, 0.9555, 0], [0.18, 0.03, 0.44], 'post', DARKWOOD, { chamfer: 0.005 }),
    slab('box_shell', [0, Y0, 0], archP(W, Hr, W), 2 * Z, 'mailbox', BLUE),
    slab('box_inside', [0, Y0, 0.012], archIn, 2 * Z, 'mailbox', {}),
    cut('box_shell', 'box_inside'),
    cyl('flag_pin', [W, Y0 + 0.07, 0.08], [FX - 0.004, Y0 + 0.07, 0.08], 0.01, 'mailbox', IRON, { segments: 8 }),
    slab('door_panel', [0, Y0, Z + 0.005], archP(W, Hr, W), 0.01, 'door', BLUE),
    box('door_latch', [0, Y0 + 0.16, Z + 0.017], [0.05, 0.018, 0.014], 'door', look('#e0e0e0', 'chrome'), { chamfer: 0.003 }),
    box('flag_arm', [FX, Y0 + 0.07, -0.04], [0.008, 0.025, 0.26], 'flag', RED),
    box('flag_plate', [FX, Y0 + 0.112, -0.14], [0.008, 0.085, 0.07], 'flag', RED),
    { op: 'add_clip', name: 'mail', duration: 4, interp: 'smooth', keys: { door: [[0, 0], [0.4, 0], [0.9, 95], [2.6, 95], [3.1, 0], [4, 0]], flag: [[0, 0], [1.1, 0], [1.5, 85], [3.3, 85], [3.7, 0], [4, 0]] } },
  ];
  base({ type: 'mailbox', aliases: ['postbox', 'letterbox', 'mail_box'], height: 1.2,
    description: 'a rural mailbox (1.21 m) on a wooden post: an arched blue tin box (hollow, open at the front) on bone mailbox, its door on bone door (hinge x along the bottom front edge, 0..100 opens it down), a red flag on bone flag (hinge x, 0..90 raises it); clip mail (the door drops open, the flag goes up, both go back)',
    next: "make it act: gestures hatch {bone:'door', angle:95} (the door flops open and shut), confetti {from:'door.head'} (a surprise inside), symbols {style:'hearts', at:'mailbox.tail'} (a love letter), poof. Letters go INSIDE: floor y 0.978, x -0.11..0.11, z -0.23..0.24. render clip 'mail' to see it.",
    ops,
    gestures: [
      { op: 'gesture', kind: 'hatch', bone: 'door', angle: 95, name: 'door_flop' },
      { op: 'gesture', kind: 'confetti', from: 'door.head', name: 'surprise' },
      { op: 'gesture', kind: 'symbols', style: 'hearts', at: 'mailbox.tail', name: 'love_letter' },
      { op: 'gesture', kind: 'poof', name: 'poof' },
    ] });
}

// =====================================================================================================
// ANVIL (0.4 m): a blacksmith's anvil on a tree-stump block, a glowing hot bar on its face and a hammer (bone hammer,
// hinge z at the handle end: negative lifts it); clip strike (the hammer lifts and bangs down, sparks fly)
{
  const AIRON = look('#4a4e56', 'iron');
  const ops = [
    bone('root', [0, 0, 0], [0, 0.05, 0]),
    bone('anvil', [0, 0.143, 0], [0, 0.368, 0], 'root'),
    bone('hammer', [0.2, 0.38, 0], [-0.02, 0.4165, 0], 'anvil'),
    hinge('hammer', 'z', -55, 0),
    cyl('stump', [0, 0, 0], [0, 0.14, 0], 0.17, 'root', look('#5a3a22', 'wood'), { segments: 12 }),
    cyl('stump_top', [0, 0.139, 0], [0, 0.143, 0], 0.158, 'root', look('#c49a6c', 'wood'), { segments: 12 }),
    hull('anvil_foot', [...[-1, 1].flatMap((a) => [-1, 1].flatMap((b) => [[a * 0.15, 0.143, b * 0.1], [a * 0.1, 0.195, b * 0.066]]))], 'anvil', AIRON),
    hull('anvil_waist', [...[-1, 1].flatMap((a) => [-1, 1].flatMap((b) => [[a * 0.1, 0.19, b * 0.066], [a * 0.07, 0.25, b * 0.045]]))], 'anvil', AIRON),
    hull('anvil_neck', [...[-1, 1].flatMap((a) => [-1, 1].flatMap((b) => [[a * 0.07, 0.245, b * 0.045], [a * 0.11, 0.295, b * 0.065]]))], 'anvil', AIRON),
    box('anvil_body', [0.01, 0.325, 0], [0.32, 0.07, 0.13], 'anvil', AIRON, { chamfer: 0.008 }),
    cone('anvil_horn', [-0.14, 0.322, 0], [-0.31, 0.348, 0], 0.04, 0.006, 'anvil', AIRON, { segments: 12 }),
    box('anvil_heel', [0.19, 0.337, 0], [0.06, 0.046, 0.1], 'anvil', AIRON, { chamfer: 0.006 }),
    box('anvil_face', [0.04, 0.364, 0], [0.36, 0.008, 0.12], 'anvil', look('#9aa1aa', 'brushed')),
    box('hot_bar', [-0.02, 0.377, 0], [0.12, 0.018, 0.03], 'anvil', look('#ff7a22', 'glow', { emissive: '#ff5a14', glow: 1.3 }), { chamfer: 0.003 }),
    cyl('hammer_handle', [0.2, 0.38, 0], [-0.02, 0.4165, 0], 0.012, 'hammer', LIGHTWOOD, { segments: 8 }),
    box('hammer_head', [-0.02, 0.4165, 0], [0.06, 0.06, 0.13], 'hammer', look('#5b5f68', 'steel'), { chamfer: 0.006 }),
    { op: 'add_clip', name: 'strike', duration: 1.2, keys: { hammer: [[0, -10], [0.06, 0], [0.11, -3], [0.17, 0], [0.45, 0], [0.85, -42], [1.0, -44], [1.2, -10]] } },
    { op: 'gesture', kind: 'sparks', into: 'strike', from: [-0.02, 0.39, 0], mode: 'burst', spread: 55 },
  ];
  base({ type: 'anvil', aliases: ['smithy_anvil', 'blacksmith_anvil'], height: 0.44,
    description: "a blacksmith's anvil on a tree-stump block (0.4 m to the face): horn, heel and a polished face, a glowing hot bar on it and a hammer resting on the bar (bone hammer, hinge z at the handle end, 0 to -55: negative lifts it); clip strike (the hammer lifts and bangs down on the bar, sparks burst)",
    next: "make it act: gestures sparks {from:[-0.02,0.39,0], mode:'stream'} (grinding), steam {from:[-0.02,0.39,0], dir:[0,1,0], mode:'whoosh'} (quenching hiss), embers {from:[-0.02,0.39,0], area:0.05}, smoke {from:[-0.02,0.39,0], color:'#e8e8ee'}. render clip 'strike' to see it.",
    ops,
    gestures: [
      { op: 'gesture', kind: 'sparks', from: [-0.02, 0.39, 0], mode: 'stream', name: 'grind' },
      { op: 'gesture', kind: 'steam', from: [-0.02, 0.39, 0], dir: [0, 1, 0], mode: 'whoosh', name: 'quench' },
      { op: 'gesture', kind: 'embers', from: [-0.02, 0.39, 0], area: 0.05, name: 'embers' },
      { op: 'gesture', kind: 'smoke', from: [-0.02, 0.39, 0], color: '#e8e8ee', name: 'smoke' },
    ] });
}

await run();
