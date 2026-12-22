// Shipped vehicle bases: rowboat, pirate_ship, rocket, airplane, helicopter, hot_air_balloon, submarine, train, ufo,
// bicycle, tractor.  node vehicles.mjs [--write] [--only=rowboat,train]
// Conventions: the vehicle faces +z, its left is +x, y is up. Machines are exact solids on bones; moving parts
// (wheels, oars, propellers, rotors, rings, periscopes) sit on their own hinged/sliding bones with clips.
import { base, run } from './lib.mjs';

// ---------- helpers ----------
const r3 = (v) => Math.round(v * 10000) / 10000;
const P = (a) => a.map(r3);
const bone = (name, head, tail, parent) => ({ op: 'add_bone', name, head: P(head), tail: P(tail), ...(parent ? { parent } : {}) });
const hinge = (b, axis, min, max) => ({ op: 'set_joint', bone: b, type: 'hinge', axis, ...(min !== undefined ? { min, max } : {}) });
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
const inter = (target, tool) => ({ op: 'boolean', target, tool, mode: 'intersect' });
const allow = (a, b, why) => ({ op: 'allow_overlap', a, b, why });
const AX = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] };
const circle = (R, r, n = 10) => Array.from({ length: n }, (_, i) => { const a = (i / n) * 2 * Math.PI; return [R + r * Math.cos(a), r * Math.sin(a)]; });
const torus = (name, center, axis, R, r, b, lk, extra = {}) => lathe(name, center, center.map((v, i) => v + AX[axis][i] * 0.1), circle(R, r), b, lk, { segments: 24, ...extra });
const mirrorX = (pts) => pts.flatMap(([x, y, z]) => (Math.abs(x) < 1e-9 ? [[0, y, z]] : [[x, y, z], [-x, y, z]]));
const spinKeys = (D, turns, n = 8) => Array.from({ length: n + 1 }, (_, i) => [r3((i / n) * D), r3((i / n) * turns * 360)]);
const DEG = Math.PI / 180;

// a spoked wheel on bone b turning about the x axis: tyre ring, rim, hub, spokes (all exact solids)
function wheelX(name, c, R, w, b, { tyre, rim, hub, spokes = 6, tyreR, spokeW, hubR } = {}) {
  const tr = tyreR ?? R * 0.16, x0 = c[0] - w / 2, x1 = c[0] + w / 2;
  return [
    lathe(`${name}_tyre`, [x0, c[1], c[2]], [x1, c[1], c[2]], [[R - tr * 2, 0], [R - tr * 0.4, 0], [R, w * 0.25], [R, w * 0.75], [R - tr * 0.4, w], [R - tr * 2, w]], b, tyre, { segments: 28 }),
    lathe(`${name}_rim`, [x0 + w * 0.15, c[1], c[2]], [x1 - w * 0.15, c[1], c[2]], [[R - tr * 2.6, 0], [R - tr * 1.8, 0], [R - tr * 1.8, w * 0.7], [R - tr * 2.6, w * 0.7]], b, rim, { segments: 28 }),
    cyl(`${name}_hub`, [x0 - 0.01, c[1], c[2]], [x1 + 0.01, c[1], c[2]], hubR ?? Math.max(R * 0.16, 0.02), b, hub, { segments: 14 }),
    box(`${name}_spoke`, [c[0], c[1] + (R - tr * 2) / 2, c[2]], [w * 0.35, R - tr * 2, spokeW ?? Math.max(R * 0.07, 0.014)], b, rim, { pattern: { count: spokes, axis: 'x', center: P(c) } }),
  ];
}

// ---------- palette ----------
const WOOD = look('#9a6334', 'wood'), DARKWOOD = look('#5e3b1a', 'wood'), LIGHTWOOD = look('#c79a5e', 'wood');
const IRON = look('#3d4048', 'iron'), STEEL = look('#b9c0c8', 'steel'), BRASS = look('#c99a3e', 'gold'), CHROME = look('#d8dde2', 'chrome');
const RUBBER = look('#26272b', 'rubber'), GLASS = look('#9fd4ee', 'gloss', { opacity: 0.45 }), WHITE = look('#f1eee6', 'paint');
const ROPE = look('#c9ad7a', 'cloth'), CANVAS = look('#efe6cf', 'cloth');

// =====================================================================================================
// ROWBOAT (3 m long): a clinker-style wooden dinghy: blue painted hull (hollow), white gunwale band, plank floor,
// three thwarts, brass oarlocks; oars on bones oar.L / oar.R (ball joints at the oarlocks); clips rock and row
{
  const outer = mirrorX([
    [0.12, 0, -1.2], [0.12, 0, 0.9], [0.5, 0.17, -1.05], [0.6, 0.17, -0.1], [0.44, 0.17, 0.85],
    [0.25, 0.12, -1.45], [0.46, 0.6, -1.5], [0.7, 0.62, -0.4], [0.68, 0.62, 0.45], [0.36, 0.64, 1.15], [0, 0.7, 1.5], [0, 0.18, 1.32],
  ]);
  const inner = outer.map(([x, y, z]) => [x * 0.88, Math.max(y, 0.07) + (y > 0.5 ? 0.6 : 0.02), z * 0.94]);
  const Y = 0.42, OZ = 0.05, LOCK = 0.69;
  const BLUE = look('#3f7fc0', 'paint'), RED = look('#c8462f', 'paint');
  const oar = (s) => {
    const n = s > 0 ? 'L' : 'R', b = `oar.${n}`, h = [s * 0.2, 0.79, OZ], l = [s * LOCK, 0.7, OZ];
    const dir = [l[0] - h[0], l[1] - h[1], 0], L = Math.hypot(dir[0], dir[1]), u = [dir[0] / L, dir[1] / L, 0];
    const at = (d) => [h[0] + u[0] * d, h[1] + u[1] * d, OZ];
    const tip = at(2.0), bc = at(1.75);
    return [
      cyl(`${b}_grip`, h, at(0.16), 0.032, b, DARKWOOD, { segments: 10 }),
      cyl(`${b}_loom`, at(0.16), at(1.5), 0.026, b, LIGHTWOOD, { segments: 10 }),
      cyl(`${b}_collar`, at(0.44), at(0.53), 0.033, b, look('#3a2a1e', 'leather'), { segments: 10 }),
      hull(`${b}_blade`, [at(1.45), ...[-1, 1].flatMap((k) => [[tip[0], tip[1], OZ + k * 0.085], [bc[0], bc[1], OZ + k * 0.08]])], b, RED, { radius: 0.012, segments: 8 }),
    ];
  };
  const ops = [
    bone('root', [0, 0, 0], [0, 0.15, 0]),
    bone('hull', [0, 0.35, 0], [0, 0.35, 0.6], 'root'),
    bone('oar.L', [LOCK, 0.7, OZ], [LOCK + 1.2, 0.45, OZ], 'hull'),
    bone('oar.R', [-LOCK, 0.7, OZ], [-LOCK - 1.2, 0.45, OZ], 'hull'),
    ...['L', 'R'].map((n) => ({ op: 'set_joint', bone: `oar.${n}`, type: 'ball', limits: { x: [-20, 20], y: [-50, 50], z: [-35, 35] } })),
    hull('hull_shell', outer, 'hull', BLUE),
    hull('hull_inside', inner, 'hull', {}),
    cut('hull_shell', 'hull_inside'),
    // white gunwale band: the outer hull a touch fatter, cut to a band below the rim
    hull('gunwale_band', outer.map(([x, y, z]) => [x * 1.02, y, z * 1.01]), 'hull', WHITE),
    box('band_slab', [0, 0.59, 0], [2, 0.12, 4], 'hull', {}),
    inter('gunwale_band', 'band_slab'),
    hull('band_inside', inner, 'hull', {}),
    cut('gunwale_band', 'band_inside'),
    // planking lines: dark strakes round the hull
    ...[0.27, 0.42].map((y, i) => { const nm = `strake_${i + 1}`; return [
      hull(nm, outer.map(([x, yy, z]) => [x * 1.012, yy, z * 1.006]), 'hull', look('#2f5f93', 'paint')),
      box(`${nm}_slab`, [0, y, 0], [2, 0.025, 4], 'hull', {}), inter(nm, `${nm}_slab`),
      hull(`${nm}_in`, outer.map(([x, yy, z]) => [x * 0.985, yy, z * 0.99]), 'hull', {}), cut(nm, `${nm}_in`)]; }).flat(),
    box('floorboards', [0, 0.1, -0.1], [0.62, 0.03, 2.1], 'hull', LIGHTWOOD),
    ...[[-0.85, 0.82], [OZ - 0.1, 1.12], [0.75, 0.82]].map(([z, w], i) => box(`thwart_${i + 1}`, [0, Y, z], [w, 0.045, 0.26], 'hull', WOOD, { chamfer: 0.008 })),
    box('stern_seat', [0, Y, -1.25], [0.62, 0.045, 0.3], 'hull', WOOD, { chamfer: 0.008 }),
    box('keel', [0, 0.035, -0.15], [0.07, 0.07, 2.3], 'hull', DARKWOOD),
    ...[-1, 1].flatMap((s) => [
      cyl(`oarlock_post_${s > 0 ? 'L' : 'R'}`, [s * LOCK, 0.6, OZ], [s * LOCK, 0.67, OZ], 0.022, 'hull', BRASS, { segments: 8 }),
      ...halfRingY(`oarlock_${s > 0 ? 'L' : 'R'}`, [s * LOCK, 0.69, OZ], 0.045, 0.011, 'hull', BRASS),
    ]),
    torus('bow_ring', [0, 0.6, 1.41], 'z', 0.04, 0.009, 'hull', BRASS, { segments: 12 }),
    ...oar(1), ...oar(-1),
    allow('oar.*_loom', 'oarlock_*', 'the oar shaft turns in its oarlock'),
    allow('oar.*_collar', 'oarlock_*', 'the leather collar rides in the oarlock'),
    allow('oar.*', 'gunwale_band', 'the oar rests over the gunwale at the oarlock'),
    allow('oar.*', 'hull_shell', 'the oar rests over the gunwale at the oarlock'),
    { op: 'add_clip', name: 'rock', duration: 4, interp: 'smooth', keys: { hull: [[0, [0, 0, 0]], [1, [1.5, 0, 5]], [2, [0, 0, 0]], [3, [-1.5, 0, -5]], [4, [0, 0, 0]]] } },
    { op: 'add_clip', name: 'row', duration: 2.4, interp: 'smooth', keys: {
      hull: [[0, [0, 0, 0]], [0.5, [-2.2, 0, 0]], [1.2, [0.6, 0, 0]], [2.4, [0, 0, 0]]],
      'oar.L': [[0, [0, -35, -24]], [1.1, [0, 32, -24]], [1.4, [0, 34, 4]], [2.2, [0, -33, 4]], [2.4, [0, -35, -24]]],
      'oar.R': [[0, [0, 35, 24]], [1.1, [0, -32, 24]], [1.4, [0, -34, -4]], [2.2, [0, 33, -4]], [2.4, [0, 35, 24]]],
    } },
  ];
  base({ type: 'rowboat', aliases: ['rowing_boat', 'dinghy', 'skiff', 'row_boat'], height: 0.7,
    description: 'a wooden rowboat (3 m long, 0.7 m to the bow): a hollow blue hull with a white gunwale band and strakes, plank floor, three thwarts and a stern seat, brass oarlocks; red-bladed oars on bones oar.L / oar.R (ball joints at the oarlocks), everything rides bone hull (pivot at the waterline); clips rock (the hull rolls and pitches on the water, loops) and row (the oars sweep, dip and pull, the boat surges)',
    next: "make it act: gestures splash {at:[0,0,1.55]} (the bow slaps a wave), drip {from:'oar.L.tail'} (water off the blade), fireflies {at:'hull.head', radius:1.5}, falling_leaves {from:[0,2.5,0]}. A rower sits on thwart_2 (y 0.44, z -0.05) facing the stern. render clip 'rock' or 'row'.",
    ops,
    gestures: [
      { op: 'gesture', kind: 'splash', at: [0, 0, 1.55], name: 'bow_splash' },
      { op: 'gesture', kind: 'drip', from: 'oar.L.tail', name: 'drip' },
      { op: 'gesture', kind: 'fireflies', at: 'hull.head', radius: 1.5, name: 'fireflies' },
      { op: 'gesture', kind: 'falling_leaves', from: [0, 2.5, 0], name: 'leaves' },
    ] });
}

// an oarlock fork: a ring about x (the oar passes through it) cut to its upper half
function halfRingY(name, center, R, r, b, lk) {
  const s = (R + r) * 2.4, c = [center[0], center[1] - s / 2, center[2]];
  return [torus(name, center, 'x', R, r, b, lk, { segments: 14 }), box(`${name}_cut`, c, [s, s, s], b, {}), cut(name, `${name}_cut`)];
}
// a skin of `pts` (a hull) cut to the band y0..y1: paint bands, waterlines, port lids that follow a curved hull
function band(name, pts, y0, y1, b, lk, grow = 1.012) {
  return [
    hull(name, pts.map(([x, y, z]) => [x * grow, y, z * (1 + (grow - 1) / 2)]), b, lk),
    box(`${name}_slab`, [0, (y0 + y1) / 2, 0], [20, y1 - y0, 40], b, {}), inter(name, `${name}_slab`),
    hull(`${name}_in`, pts.map(([x, y, z]) => [x * (2 - grow), y, z * (1 - (grow - 1) / 2)]), b, {}), cut(name, `${name}_in`),
  ];
}

// =====================================================================================================
// PIRATE SHIP (12 m long, 8 m to the flag): a chunky galleon: brown hull with a red bottom and a gold wale, cannon
// ports and cannons, a stern castle with glowing windows and a helm, two square-rigged masts and a mizzen, a jib on the
// bowsprit, a jolly roger; sails on hinged bones, the flag a cloth chain flag_1..5; clip rock
{
  const outer = mirrorX([
    [0.3, 0, -3.4], [0.3, 0, 3.0], [1.3, 0.55, -3.6], [1.75, 0.7, -1.0], [1.6, 0.7, 1.6], [0.8, 0.6, 3.6],
    [1.6, 2.2, -4.7], [1.85, 2.15, -1.2], [1.75, 2.15, 1.6], [1.05, 2.3, 3.9], [0, 2.45, 4.9], [1.1, 1.0, -4.55], [0, 0.5, 4.2],
  ]);
  const DK = 1.7; // deck height
  const inner = outer.map(([x, y, z]) => [x * 0.9, y < DK ? DK : y + 1, z * 0.92]);
  const HULLW = look('#6b4226', 'wood'), DECKW = look('#c49a62', 'wood'), GOLDP = look('#e0b040', 'paint'), REDP = look('#a8322a', 'paint');
  const BLACK = look('#1b1b1e', 'paint'), MAST = look('#7a4b26', 'wood');
  const castle = mirrorX([[1.5, DK, -4.6], [1.72, DK, -2.4], [1.52, 3.0, -4.8], [1.74, 3.0, -2.4]]);
  const castleIn = castle.map(([x, y, z]) => [x * 0.9, y > 2.9 ? 3.6 : 3.0, z > -3 ? z - 0.12 : z * 0.97]);
  // masts: [name, z, foot y, top y, radius]
  const masts = [['mast_main', 0.2, DK, 7.5, 0.17], ['mast_fore', 2.7, DK, 6.6, 0.15], ['mast_mizzen', -3.5, 3.0, 6.0, 0.12]];
  // square sails: [bone, mast z, yard y, foot y, half width at the yard, at the foot]
  const sails = [['sail_main_1', 0.2, 4.7, 2.9, 2.0, 2.2], ['sail_main_2', 0.2, 6.9, 5.25, 1.5, 1.75], ['sail_fore_1', 2.7, 4.5, 2.9, 1.7, 1.9], ['sail_fore_2', 2.7, 6.15, 4.8, 1.3, 1.5]];
  const sailOps = sails.flatMap(([b, z, yy, yb, w0, w1], i) => {
    const z0 = z + 0.24, bulge = 0.45, ym = (yy + yb) / 2;
    return [
      bone(b, [0, yy, z0], [0, yb, z0], masts.find((m) => m[1] === z)[0]),
      hinge(b, 'x', -25, 4),
      hull(`${b}_cloth`, [...mirrorX([[w0, yy, z0], [w1, yb, z0], [w0 * 0.92, yy - 0.12, z0 + bulge * 0.5], [w1 * 0.92, yb + 0.12, z0 + bulge * 0.5], [w0 * 0.85, ym, z0 + bulge], [w0, ym, z0 - 0.03]])], b, CANVAS),
      cyl(`yard_${i + 1}`, [-w0 - 0.15, yy, z + 0.2], [w0 + 0.15, yy, z + 0.2], 0.075, masts.find((m) => m[1] === z)[0], MAST, { segments: 8 }),
    ];
  });
  const ports = [-2.4, -1.0, 0.4, 1.8];
  const flagY = 7.95, flagZ0 = 0.27, FL = 1.15, FH = 0.72;
  const ops = [
    bone('root', [0, 0, 0], [0, 0.3, 0]),
    bone('hull', [0, 1.2, 0], [0, 1.2, 1.2], 'root'),
    ...masts.map(([n, z, y0, y1]) => bone(n, [0, y0, z], [0, y1, z], 'hull')),
    bone('flagpole', [0, 7.5, 0.2], [0, 8.15, 0.2], 'mast_main'),
    bone('helm', [0, 3.55, -2.6], [0, 3.55, -2.4], 'hull'),
    hinge('helm', 'z', -180, 180),
    bone('sail_mizzen', [0, 5.75, -3.36], [0, 3.95, -3.36], 'mast_mizzen'),
    hinge('sail_mizzen', 'y', -30, 30),
    bone('lantern', [0, 3.5, -4.95], [0, 3.72, -4.95], 'hull'),
    // ---- hull
    hull('hull_body', outer, 'hull', HULLW),
    hull('hull_cavity', inner, 'hull', {}),
    cut('hull_body', 'hull_cavity'),
    ...band('bottom_paint', outer, -0.1, 0.62, 'hull', REDP),
    ...band('wale', outer, 1.92, 2.04, 'hull', GOLDP, 1.016),
    ...band('top_rail', outer, 2.12, 2.6, 'hull', look('#4a2c17', 'wood'), 1.01),
    hull('deck', inner.map(([x, y, z]) => [x, Math.min(y, DK + 0.04), z]), 'hull', DECKW),
    // gun ports: black lids that follow the hull, a cannon through each
    ...[-1, 1].flatMap((s) => { const n = s > 0 ? 'L' : 'R'; return [
      box(`port_cut_${n}`, [s * 1.9, 1.3, ports[0]], [0.8, 0.42, 0.46], 'hull', {}, { pattern: { count: 4, step: [0, 0, 1.4] } }),
      hull(`ports_${n}`, outer.map(([x, y, z]) => [x * 1.02, y, z * 1.01]), 'hull', BLACK),
      inter(`ports_${n}`, `port_cut_${n}`),
      ...ports.map((z, i) => cyl(`cannon_${n}${i + 1}`, [s * 1.45, 1.3, z], [s * 2.12, 1.3, z], 0.12, 'hull', IRON, { segments: 10 })),
      ...ports.map((z, i) => cyl(`muzzle_${n}${i + 1}`, [s * 2.02, 1.3, z], [s * 2.15, 1.3, z], 0.155, 'hull', IRON, { segments: 10 })),
    ]; }),
    // ---- stern castle
    hull('castle', castle, 'hull', HULLW),
    hull('castle_rail', castle.map(([x, y, z]) => [x, y > 2.9 ? 3.4 : 2.9, z]), 'hull', look('#4a2c17', 'wood')),
    hull('castle_rail_in', castleIn, 'hull', {}),
    cut('castle_rail', 'castle_rail_in'),
    box('castle_trim', [0, 2.95, -3.55], [3.56, 0.1, 2.5], 'hull', GOLDP),
    box('stern_window', [-0.6, 2.4, -4.72], [0.34, 0.4, 0.2], 'hull', look('#ffd36a', 'glow', { emissive: 'self', glow: 0.9 }), { pattern: { count: 3, step: [0.6, 0, 0] } }),
    box('stern_frame', [0, 2.4, -4.68], [2.2, 0.56, 0.12], 'hull', GOLDP),
    cyl('helm_post', [0, 3.0, -2.6], [0, 3.5, -2.6], 0.07, 'hull', DARKWOOD, { segments: 8 }),
    torus('helm_wheel', [0, 3.55, -2.53], 'z', 0.34, 0.035, 'helm', LIGHTWOOD, { segments: 18 }),
    box('helm_spoke', [0, 3.55 + 0.22, -2.53], [0.04, 0.58, 0.04], 'helm', LIGHTWOOD, { pattern: { count: 4, axis: 'z', center: [0, 3.55, -2.53] } }),
    cyl('helm_hub', [0, 3.55, -2.6], [0, 3.55, -2.46], 0.07, 'helm', BRASS, { segments: 10 }),
    cyl('lantern_post', [0, 3.3, -4.85], [0, 3.52, -4.85], 0.04, 'hull', IRON, { segments: 6 }),
    box('lantern_arm', [0, 3.52, -4.9], [0.06, 0.05, 0.16], 'hull', IRON),
    ball('lantern_glass', [0, 3.62, -4.95], 0.1, 'lantern', look('#ffcf5a', 'glow', { emissive: 'self', glow: 1.2 }), { segments: 10 }),
    // ---- masts, yards, sails, crow's nest, bowsprit, jib
    ...masts.map(([n, z, y0, y1, r]) => cone(`${n}_pole`, [0, y0 - 0.05, z], [0, y1, z], r, r * 0.65, n, MAST, { segments: 10 })),
    ...sailOps,
    hull('sail_mizzen_cloth', [[0, 5.75, -3.36], [0, 3.95, -3.36], [0, 3.95, -5.1], [0.28, 4.6, -4.1], [-0.05, 4.6, -4.1]], 'sail_mizzen', CANVAS),
    cyl('boom_mizzen', [0, 3.92, -3.3], [0, 3.92, -5.2], 0.06, 'mast_mizzen', MAST, { segments: 8 }),
    lathe('crows_nest', [0, 4.82, 0.2], [0, 5.3, 0.2], [[0, 0], [0.42, 0], [0.48, 0.48], [0.4, 0.48], [0.36, 0.08], [0, 0.08]], 'mast_main', DARKWOOD, { segments: 14 }),
    cyl('flagpole_rod', [0, 7.45, 0.2], [0, 8.15, 0.2], 0.05, 'flagpole', DARKWOOD, { segments: 8 }),
    ball('flagpole_knob', [0, 8.18, 0.2], 0.08, 'flagpole', GOLDP, { segments: 8 }),
    cyl('bowsprit', [0, 2.2, 4.4], [0, 3.35, 6.1], 0.12, 'hull', MAST, { segments: 8 }),
    hull('jib', [[0, 3.25, 5.9], [0, 5.3, 3.75], [0, 2.55, 4.35], [0.18, 3.4, 4.7]], 'hull', CANVAS),
    ...[-1, 1].flatMap((s) => [[0.2, 7.2], [2.7, 6.3]].flatMap(([z, top], j) => [0, 1, 2].map((k) => cyl(`shroud_${s > 0 ? 'L' : 'R'}${j + 1}_${k + 1}`, [s * 1.68, 2.2, z - 0.85 + k * 0.3], [0, top, z - 0.17], 0.025, 'hull', look('#3a3027', 'cloth'), { segments: 5 })))),
    // ---- the jolly roger: a cloth chain flag_1..5 with a painted skull and crossbones
    { op: 'add_chain', name: 'flag', parent: 'flagpole', from: [0, flagY, flagZ0], to: [0, flagY, flagZ0 + FL], count: 5 },
    ...[1, 2, 3, 4, 5].map((i) => ({ op: 'set_joint', bone: `flag_${i}`, type: 'ball', limits: { x: [-6, 6], y: [-75, 75], z: [-18, 18] } })),
    // rigid cloth panels, one per chain bone (a thin SDF sheet this size breaks into a grid)
    ...[0, 1, 2, 3, 4].map((i) => box(`flag_${i + 1}_cloth`, [0, flagY, flagZ0 + (i + 0.5) * FL / 5], [0.05, FH, FL / 5 + 0.03], `flag_${i + 1}`, look('#151517', 'cloth'))),
    cyl('flag_skull', [-0.04, flagY + 0.07, flagZ0 + FL * 0.5], [0.04, flagY + 0.07, flagZ0 + FL * 0.5], 0.12, 'flag_3', look('#f2efe6', 'paint'), { segments: 14 }),
    box('flag_jaw', [0, flagY - 0.05, flagZ0 + FL * 0.5], [0.08, 0.08, 0.13], 'flag_3', look('#f2efe6', 'paint')),
    ...[-1, 1].map((s) => cyl(`flag_eye_${s > 0 ? 'F' : 'B'}`, [-0.05, flagY + 0.09, flagZ0 + FL * 0.5 + s * 0.05], [0.05, flagY + 0.09, flagZ0 + FL * 0.5 + s * 0.05], 0.032, 'flag_3', look('#151517', 'paint'), { segments: 8 })),
    ...[-1, 1].map((s) => box(`flag_bone_${s > 0 ? 'A' : 'B'}`, [0, flagY - 0.17, flagZ0 + FL * 0.5], [0.07, 0.05, 0.36], 'flag_3', look('#f2efe6', 'paint'), { rotation: [s * 32, 0, 0] })),
    allow('flag_*', 'flag_*', 'cloth panels of one flag lap over each other'),
    allow('flag_1_cloth', 'flagpole_rod', 'the flag is bent to its pole'),
    allow('sail_*', 'yard_*', 'the sail is bent to its yard'),
    allow('sail_mizzen_cloth', 'boom_mizzen', 'the mizzen sail is laced to its boom'),
    allow('sail_mizzen_cloth', 'mast_mizzen_pole', 'the mizzen sail is laced to its mast'),
    allow('helm_*', 'helm_post', 'the wheel turns on its post'),
    { op: 'add_clip', name: 'rock', duration: 4, interp: 'smooth', keys: {
      hull: [[0, [0, 0, 0]], [1, [1.2, 0, 3.5]], [2, [0, 0, 0]], [3, [-1.2, 0, -3.5]], [4, [0, 0, 0]]],
      sail_main_1: [[0, -6], [1, -12], [2, -5], [3, -11], [4, -6]], sail_main_2: [[0, -8], [1.2, -13], [2.2, -6], [3.2, -12], [4, -8]],
      sail_fore_1: [[0, -5], [0.8, -11], [1.8, -4], [2.8, -10], [4, -5]], sail_fore_2: [[0, -7], [1.1, -12], [2.1, -6], [3.1, -11], [4, -7]],
      sail_mizzen: [[0, 0], [1, 6], [2, 0], [3, -6], [4, 0]],
      helm: [[0, 0], [1, 25], [2, 0], [3, -25], [4, 0]],
    } },
    { op: 'gesture', kind: 'flag', chain: 'flag_*', into: 'rock' },
  ];
  base({ type: 'pirate_ship', aliases: ['galleon', 'pirate_galleon', 'buccaneer_ship'], height: 8.2,
    description: 'a chunky pirate galleon (12 m long with the bowsprit, 8.2 m to the flagpole): brown hull with a red bottom, gold wale and eight cannons in black ports, a stern castle with glowing windows, a lantern and a helm (bone helm, hinge z), three masts (bones mast_main, mast_fore, mast_mizzen) with four square sails on hinged bones sail_main_1/2, sail_fore_1/2 (hinge x at the yard, + billows forward) and a mizzen sail (bone sail_mizzen, hinge y), a jib, a crow\'s nest and a black jolly roger (cloth chain flag_1..5 on bone flagpole); everything rides bone hull (pivot at the waterline); clip rock (the hull rolls and pitches, the sails fill and slacken, the helm turns, the flag flutters; loops)',
    next: "make it act: gestures smoke {from:[2.15,1.3,0.4], color:'#d8d8dc'} (a cannon fires; muzzles at x +-2.15, y 1.3, z -2.4/-1/0.4/1.8), sparks {from:[2.15,1.3,0.4], mode:'burst', dir:[1,0.2,0]} (muzzle flash), splash {at:[0,0,6]} (the bow hits a wave), blinker {lights:['lantern'], pattern:'pulse'}, flag {chain:'flag_*', wind:2, name:'gale'} (the jolly roger in a gale). render clip 'rock'.",
    ops,
    gestures: [
      { op: 'gesture', kind: 'smoke', from: [2.15, 1.3, 0.4], color: '#d8d8dc', name: 'cannon_smoke' },
      { op: 'gesture', kind: 'sparks', from: [2.15, 1.3, 0.4], mode: 'burst', dir: [1, 0.2, 0], name: 'broadside' },
      { op: 'gesture', kind: 'splash', at: [0, 0, 6], name: 'bow_splash' },
      { op: 'gesture', kind: 'blinker', lights: ['lantern'], pattern: 'pulse', name: 'lantern' },
      { op: 'gesture', kind: 'flag', chain: 'flag_*', wind: 2, name: 'gale' },
    ] });
}

// =====================================================================================================
// ROCKET (6 m rocket on a 0.9 m pad): a retro toy rocket on three fins standing on a round launch pad: cream body with
// a red nose and fins, a porthole, a bell nozzle on bone nozzle (points down: thruster flames come out of nozzle.tail)
// over the pad's flame hole and deflector; clips idle (engine test-fire: flame and rumble) and liftoff
{
  const RED = look('#d23b2e', 'paint'), CREAM = look('#f1e9d6', 'paint'), PAD = look('#8d929b', 'metal'), HAZ = look('#f2c230', 'paint');
  const Y0 = 0.9; // pad top
  const fin = (a, i) => {
    const c = Math.cos(a * DEG), s = Math.sin(a * DEG), t = 0.07, px = [-s, c];
    const pts = [[0.55, 2.4], [0.68, 2.4], [1.35, 0.55], [1.38, 0], [1.08, 0], [0.62, 1.0]];
    return hull(`fin_${i + 1}`, pts.flatMap(([r, y]) => [-1, 1].map((k) => [r * c + k * t * px[0], y + Y0, r * s + k * t * px[1]])), 'body', RED);
  };
  const ops = [
    bone('root', [0, 0, 0], [0, 0.3, 0]),
    bone('pad', [0, 0.3, 0], [0, Y0, 0], 'root'),
    bone('body', [0, Y0 + 0.95, 0], [0, Y0 + 5.9, 0], 'root'),
    bone('nozzle', [0, Y0 + 0.98, 0], [0, Y0 + 0.55, 0], 'body'),
    // ---- the pad: a ring deck with a flame hole on four legs, a hazard rim, a deflector cone below
    cyl('pad_deck', [0, Y0 - 0.18, 0], [0, Y0, 0], 1.8, 'pad', PAD, { segments: 24 }),
    cyl('pad_hole', [0, Y0 - 0.3, 0], [0, Y0 + 0.1, 0], 0.62, 'pad', {}, { segments: 20 }),
    cut('pad_deck', 'pad_hole'),
    torus('pad_rim', [0, Y0 - 0.09, 0], 'y', 1.8, 0.1, 'pad', HAZ, { segments: 28 }),
    ...[45, 135, 225, 315].map((a, i) => box(`pad_leg_${i + 1}`, [Math.cos(a * DEG) * 1.3, (Y0 - 0.18) / 2, Math.sin(a * DEG) * 1.3], [0.28, Y0 - 0.18, 0.28], 'pad', look('#5d626b', 'metal'), { chamfer: 0.03 })),
    ...[45, 135, 225, 315].map((a, i) => box(`pad_foot_${i + 1}`, [Math.cos(a * DEG) * 1.3, 0.04, Math.sin(a * DEG) * 1.3], [0.46, 0.08, 0.46], 'pad', look('#5d626b', 'metal'), { chamfer: 0.02 })),
    cone('deflector', [0, 0, 0], [0, 0.3, 0], 0.7, 0.05, 'pad', look('#4a4d55', 'iron'), { segments: 16 }),
    // ---- the rocket
    lathe('hull_body', [0, Y0 + 0.9, 0], [0, Y0 + 1.9, 0], [[0, 0], [0.6, 0], [0.7, 0.3], [0.73, 1.5], [0.72, 2.9], [0.66, 3.6], [0, 3.6]], 'body', CREAM, { segments: 24 }),
    lathe('nose_cone', [0, Y0 + 4.5, 0], [0, Y0 + 5.5, 0], [[0, 0], [0.66, 0], [0.55, 0.55], [0.36, 1.0], [0.14, 1.35], [0, 1.45]], 'body', RED, { segments: 24 }),
    torus('nose_ring', [0, Y0 + 4.5, 0], 'y', 0.665, 0.05, 'body', look('#c9ccd1', 'metal')),
    torus('belly_band', [0, Y0 + 1.9, 0], 'y', 0.73, 0.06, 'body', RED),
    ...[0, 120, 240].map((a, i) => fin(a + 90, i)),
    cyl('porthole_rim', [0, Y0 + 3.5, 0.62], [0, Y0 + 3.5, 0.78], 0.27, 'body', BRASS, { segments: 18 }),
    cyl('porthole_glass', [0, Y0 + 3.5, 0.7], [0, Y0 + 3.5, 0.8], 0.2, 'body', look('#7fd0ff', 'gloss', { emissive: '#4fb6ff', glow: 0.35 }), { segments: 18 }),
    ...[0, 1, 2, 3, 4, 5, 6, 7].map((k) => ball(`rivet_${k + 1}`, [Math.cos(k * 45 * DEG) * 0.235, Y0 + 3.5 + Math.sin(k * 45 * DEG) * 0.235, 0.79], 0.022, 'body', BRASS, { segments: 6 })),
    lathe('nozzle_bell', [0, Y0 + 0.98, 0], [0, Y0 - 1, 0], [[0, 0], [0.32, 0], [0.33, 0.1], [0.46, 0.43], [0.4, 0.43], [0.26, 0.12], [0, 0.12]], 'nozzle', look('#55585f', 'iron'), { segments: 18 }),
    allow('fin_*', 'pad_deck', 'the fins stand on the pad'),
    { op: 'add_clip', name: 'idle', duration: 2, keys: { body: [[0, [0, 0, 0]], [0.25, [0.35, 0, -0.25]], [0.5, [-0.2, 0, 0.3]], [0.75, [0.3, 0, 0.15]], [1, [-0.3, 0, -0.2]], [1.25, [0.15, 0, 0.3]], [1.5, [-0.35, 0, -0.1]], [1.75, [0.2, 0, -0.3]], [2, [0, 0, 0]]] } },
    { op: 'gesture', kind: 'thruster', into: 'idle', from: 'nozzle.tail', size: 0.38, length: 1.05 },
    { op: 'add_clip', name: 'liftoff', duration: 4, loop: false, interp: 'smooth', moves: { body: [[0, [0, 0, 0]], [0.8, [0, 0.02, 0]], [1.6, [0, 0.6, 0]], [2.6, [0, 3, 0]], [4, [0, 9, 0]]] } },
    { op: 'gesture', kind: 'thruster', into: 'liftoff', from: 'nozzle.tail', size: 0.38, length: 1.3 },
  ];
  base({ type: 'rocket', aliases: ['rocketship', 'rocket_ship', 'space_rocket'], height: 6.85,
    description: 'a retro toy rocket (6 m) standing on three red fins on a round launch pad (0.9 m deck on four legs, a hazard rim, a flame hole and a deflector cone; bone pad), 6.85 m in all: cream body with a red nose cone and band, a brass porthole (bone body), a bell nozzle on bone nozzle (points down; flames leave nozzle.tail); clips idle (engine test-fire on the pad: a rocket flame and a rumble; loops) and liftoff (one-shot: the rocket climbs off the pad on its flame, the pad stays)',
    next: "make it act: gestures thruster {from:'nozzle.tail', throttle:'ignite'} (sputter then roar), smoke {from:'nozzle.tail', color:'#e8e8ee'} (exhaust cloud), sparks {from:'nozzle.tail', mode:'stream', dir:[0,-1,0]}, blinker {at:{at:'body.tail', offset:[0,0.1,0]}, pattern:'beacon'}. render clip 'idle' or 'liftoff'.",
    ops,
    gestures: [
      { op: 'gesture', kind: 'thruster', from: 'nozzle.tail', throttle: 'ignite', name: 'ignite' },
      { op: 'gesture', kind: 'smoke', from: 'nozzle.tail', color: '#e8e8ee', name: 'smoke' },
      { op: 'gesture', kind: 'sparks', from: 'nozzle.tail', mode: 'stream', dir: [0, -1, 0], name: 'sparks' },
      { op: 'gesture', kind: 'blinker', at: { at: 'body.tail', offset: [0, 0.1, 0] }, pattern: 'beacon', name: 'beacon' },
    ] });
}

// =====================================================================================================
// AIRPLANE (8 m long): a chunky little prop plane on tricycle gear: rounded fuselage, low wing with red tips, a bubble
// canopy, tail fin and tailplane, a two-blade propeller on bone propeller (hinge z), wheels on hinged bones,
// navigation lamps lamp.L / lamp.R, an exhaust stub; clips idle (the prop spins) and taxi (prop and wheels)
{
  const BODY = look('#f2c230', 'paint'), TRIM = look('#d0402e', 'paint'), DARK = look('#2d3038', 'metal');
  const fus = mirrorX([[0.55, 1.05, 2.6], [0.55, 1.95, 2.6], [0.62, 0.85, 0.8], [0.62, 2.0, 0.8], [0.55, 0.95, -0.6], [0.5, 2.0, -0.6], [0.12, 1.65, -4.0], [0.12, 2.05, -4.0]]);
  const wheel = (n, c, R, w, parent) => [bone(n, [c[0], c[1], c[2]], [c[0] + (c[0] >= 0 ? 0.15 : -0.15), c[1], c[2]], parent), hinge(n, 'x'), ...wheelX(n, c, R, w, n, { tyre: RUBBER, rim: WHITE, hub: DARK, spokes: 5 })];
  const ops = [
    bone('root', [0, 0, 0], [0, 0.3, 0]),
    bone('body', [0, 1.5, 0.4], [0, 1.5, 2.4], 'root'),
    bone('propeller', [0, 1.5, 3.4], [0, 1.5, 3.85], 'body'),
    hinge('propeller', 'z'),
    bone('lamp.L', [4.42, 1.0, 1.25], [4.42, 1.0, 1.45], 'body'),
    bone('lamp.R', [-4.42, 1.0, 1.25], [-4.42, 1.0, 1.45], 'body'),
    bone('exhaust', [0.52, 1.12, 2.45], [0.66, 0.98, 2.15], 'body'),
    hull('fuselage', fus, 'body', BODY, { radius: 0.12, segments: 10 }),
    ...band('cheat_line', fus.map(([x, y, z]) => [x + 0.12 * Math.sign(x), y, z]), 1.45, 1.6, 'body', TRIM, 1.03),
    lathe('cowling', [0, 1.5, 2.45], [0, 1.5, 3.45], [[0, 0], [0.66, 0], [0.68, 0.6], [0.6, 0.95], [0.5, 1.0], [0, 1.0]], 'body', TRIM, { segments: 20 }),
    cyl('intake', [0, 1.5, 3.4], [0, 1.5, 3.46], 0.4, 'body', DARK, { segments: 16 }),
    hull('canopy', [[0, 2.0, 1.55], [0, 2.0, -0.6], [0, 2.62, 0.55], [0, 2.55, -0.1], ...mirrorX([[0.45, 2.0, 1.0], [0.42, 2.0, -0.2], [0.3, 2.45, 0.5]])], 'body', GLASS, { radius: 0.05, segments: 10 }),
    box('canopy_frame', [0, 2.38, 0.95], [0.08, 0.6, 0.08], 'body', DARK, { rotation: [-35, 0, 0] }),
    box('wing', [0, 1.0, 0.7], [9.0, 0.22, 1.5], 'body', BODY, { round: 0.09 }),
    ...[-1, 1].map((s) => box(`wingtip_${s > 0 ? 'L' : 'R'}`, [s * 4.27, 1.0, 0.7], [0.5, 0.24, 1.52], 'body', TRIM, { round: 0.09 })),
    ...[-1, 1].map((s) => ball(`lamp_${s > 0 ? 'L' : 'R'}_glass`, [s * 4.42, 1.0, 1.42], 0.1, `lamp.${s > 0 ? 'L' : 'R'}`, look(s > 0 ? '#3cff6a' : '#ff3a3a', 'glow', { emissive: 'self', glow: 1 }), { segments: 8 })),
    hull('tail_fin', [[0, 1.95, -2.7], [0, 1.95, -4.15], [0, 3.25, -4.05], [0, 3.25, -3.45]], 'body', TRIM, { radius: 0.07, segments: 8 }),
    box('tailplane', [0, 1.92, -3.65], [3.2, 0.13, 0.85], 'body', BODY, { round: 0.05 }),
    cyl('exhaust_pipe', [0.5, 1.14, 2.5], [0.66, 0.98, 2.15], 0.06, 'exhaust', DARK, { segments: 8 }),
    // propeller: spinner + two blades
    cone('spinner', [0, 1.5, 3.44], [0, 1.5, 3.95], 0.26, 0.04, 'propeller', WHITE, { segments: 14 }),
    box('prop_blade', [0, 1.5, 3.52], [0.18, 2.25, 0.06], 'propeller', look('#3b2a20', 'wood'), { round: 0.025 }),
    ...[-1, 1].map((s) => box(`prop_tip_${s > 0 ? 'U' : 'D'}`, [0, 1.5 + s * 1.0, 3.52], [0.185, 0.24, 0.065], 'propeller', look('#f2c230', 'paint'), { round: 0.025 })),
    // gear: main struts from the wing, nose strut from the cowling
    ...[-1, 1].map((s) => cyl(`main_strut_${s > 0 ? 'L' : 'R'}`, [s * 1.2, 0.95, 0.55], [s * 1.33, 0.38, 0.3], 0.06, 'body', DARK, { segments: 8 })),
    cyl('nose_strut', [0, 1.0, 2.55], [0, 0.3, 2.45], 0.055, 'body', DARK, { segments: 8 }),
    box('nose_fork', [0, 0.3, 2.45], [0.2, 0.08, 0.1], 'body', DARK),
    ...wheel('wheel.L', [1.45, 0.38, 0.3], 0.38, 0.2, 'body'),
    ...wheel('wheel.R', [-1.45, 0.38, 0.3], 0.38, 0.2, 'body'),
    ...wheel('wheel_nose', [0, 0.27, 2.45], 0.27, 0.14, 'body'),
    { op: 'set_joint', bone: 'wheel.R', type: 'hinge', axis: 'x', follow: { bone: 'wheel.L' } },
    { op: 'set_joint', bone: 'wheel_nose', type: 'hinge', axis: 'x', follow: { bone: 'wheel.L', ratio: 1.41 } },
    allow('wheel*', '*_strut*', 'the wheel turns on its axle at the strut foot'),
    allow('wheel_nose*', 'nose_fork', 'the nose wheel turns in its fork'),
    allow('spinner', 'intake', 'the spinner sits in the cowling mouth'),
    allow('spinner', 'cowling', 'the spinner sits in the cowling mouth'),
    allow('prop_*', 'intake', 'the prop root sits at the cowling mouth'),
    { op: 'gesture', kind: 'rotor_spin', mode: 'run', name: 'idle' },
    { op: 'add_clip', name: 'taxi', duration: 2, keys: { propeller: spinKeys(2, -10), 'wheel.L': spinKeys(2, 1) } },
  ];
  base({ type: 'airplane', aliases: ['aeroplane', 'plane', 'prop_plane', 'light_aircraft'], height: 3.3,
    description: 'a chunky little prop plane (8 m long, 9 m span, 3.3 m tall) on tricycle gear: yellow rounded fuselage with a red cheat line and cowling, low wing with red tips, a bubble canopy, tail fin and tailplane; a two-blade propeller on bone propeller (hinge z), wheels on bones wheel.L / wheel.R / wheel_nose (hinge x, the others follow wheel.L), wingtip lamps lamp.L (green) / lamp.R (red), an exhaust stub on bone exhaust; clips idle (the prop spins as a blur, the airframe buzzes) and taxi (prop and wheels turn)',
    next: "make it act: gestures rotor_spin {mode:'spinup'} (engine start), rotor_spin {mode:'winddown'}, blinker {lights:['lamp.L','lamp.R'], pattern:'double'}, exhaust {backfire:4}, hover {height:2} (it flies). render clip 'idle' or 'taxi'.",
    ops,
    gestures: [
      { op: 'gesture', kind: 'rotor_spin', mode: 'spinup', name: 'spinup' },
      { op: 'gesture', kind: 'rotor_spin', mode: 'winddown', name: 'winddown' },
      { op: 'gesture', kind: 'blinker', lights: ['lamp.L', 'lamp.R'], pattern: 'double', name: 'strobe' },
      { op: 'gesture', kind: 'exhaust', backfire: 4, name: 'backfire' },
      { op: 'gesture', kind: 'hover', height: 2, name: 'fly' },
    ] });
}

// =====================================================================================================
// HELICOPTER (9 m long): a chunky rescue-style helicopter on skids: cabin with a glass bubble nose, tail boom, fin and
// tailplane, a four-blade main rotor on bone rotor (hinge y), a tail rotor on bone tail_rotor (hinge x), a beacon on
// the fin; clip idle (both rotors spin as blurs)
{
  const BODY = look('#e0572c', 'paint'), BELLY = look('#f1ede4', 'paint'), DARK = look('#2d3038', 'metal');
  const NC = [0, 1.75, 1.35];
  const ops = [
    bone('root', [0, 0, 0], [0, 0.3, 0]),
    bone('body', [0, 1.6, 0], [0, 1.6, 1.2], 'root'),
    bone('rotor', [0, 3.15, 0.25], [0, 3.5, 0.25], 'body'),
    hinge('rotor', 'y'),
    bone('tail_rotor', [0.14, 3.0, -5.75], [0.42, 3.0, -5.75], 'body'),
    hinge('tail_rotor', 'x'),
    bone('beacon', [0, 3.82, -6.0], [0, 3.98, -6.0], 'body'),
    box('cabin', [0, 1.75, 0.15], [2.1, 1.9, 2.6], 'body', BODY, { round: 0.42 }),
    ball('nose_ball', NC, 1.02, 'body', BODY, { segments: 20 }),
    box('nose_keep', [0, 1.0, NC[2]], [3, 1.5, 3], 'body', {}),
    inter('nose_ball', 'nose_keep'),
    ball('canopy', NC, 1.0, 'body', GLASS, { segments: 20 }),
    box('canopy_keep', [0, 2.5, NC[2] + 0.1], [3, 1.5, 3], 'body', {}),
    inter('canopy', 'canopy_keep'),
    ball('canopy_in', NC, 0.94, 'body', {}, { segments: 20 }),
    cut('canopy', 'canopy_in'),
    box('cabin_stripe', [0, 1.3, 0.15], [2.14, 0.2, 2.62], 'body', BELLY, { round: 0.05 }),
    box('door_window', [0, 2.05, -0.1], [2.14, 0.6, 0.9], 'body', look('#7fb8d8', 'gloss'), { round: 0.08 }),
    ...[-1, 1].map((s) => box(`seat_${s > 0 ? 'L' : 'R'}`, [s * 0.4, 1.35, 1.25], [0.55, 0.7, 0.45], 'body', look('#34363c', 'leather'), { round: 0.08 })),
    box('engine_cowl', [0, 2.85, -0.3], [1.2, 0.5, 1.8], 'body', BODY, { round: 0.18 }),
    cyl('engine_exhaust', [0.45, 2.85, -1.1], [0.62, 2.95, -1.35], 0.12, 'body', DARK, { segments: 10 }),
    cone('boom', [0, 2.15, -0.9], [0, 2.75, -5.85], 0.48, 0.2, 'body', BODY, { segments: 14 }),
    hull('tail_fin', [[0, 2.6, -5.0], [0, 2.75, -6.1], [0, 3.8, -6.3], [0, 3.65, -5.75]], 'body', BELLY, { radius: 0.07, segments: 8 }),
    box('tailplane', [0, 2.6, -5.0], [1.7, 0.09, 0.5], 'body', BODY, { round: 0.03 }),
    cyl('mast', [0, 3.0, 0.25], [0, 3.2, 0.25], 0.14, 'body', DARK, { segments: 10 }),
    // main rotor: hub + four blades
    cyl('rotor_hub', [0, 3.15, 0.25], [0, 3.38, 0.25], 0.24, 'rotor', DARK, { segments: 12 }),
    box('rotor_blade', [2.3, 3.27, 0.25], [4.3, 0.08, 0.34], 'rotor', look('#2a2c31', 'paint'), { pattern: { count: 4, axis: 'y', center: [0, 3.27, 0.25] } }),
    box('rotor_tip', [4.35, 3.27, 0.25], [0.3, 0.085, 0.345], 'rotor', look('#f2c230', 'paint'), { pattern: { count: 4, axis: 'y', center: [0, 3.27, 0.25] } }),
    // tail rotor
    cyl('tail_hub', [0.06, 3.0, -5.75], [0.4, 3.0, -5.75], 0.09, 'tail_rotor', DARK, { segments: 10 }),
    box('tail_blade', [0.35, 3.0, -5.75], [0.07, 1.35, 0.18], 'tail_rotor', look('#2a2c31', 'paint'), { pattern: { count: 2, axis: 'x', center: [0.35, 3.0, -5.75] } }),
    ball('beacon_lens', [0, 3.9, -6.0], 0.1, 'beacon', look('#ff3a2a', 'glow', { emissive: 'self', glow: 1 }), { segments: 8 }),
    // skids
    ...[-1, 1].flatMap((s) => { const n = s > 0 ? 'L' : 'R', x = s * 1.05; return [
      cyl(`skid_${n}`, [x, 0.1, -1.4], [x, 0.1, 2.0], 0.1, 'body', DARK, { segments: 10 }),
      cyl(`skid_tip_${n}`, [x, 0.1, 2.0], [x, 0.38, 2.35], 0.1, 'body', DARK, { segments: 10 }),
      ball(`skid_knee_${n}`, [x, 0.1, 2.0], 0.1, 'body', DARK, { segments: 10 }),
      ...[-0.7, 1.2].map((z, k) => cyl(`skid_leg_${n}${k + 1}`, [x * 0.7, 0.95, z], [x, 0.12, z - 0.05], 0.07, 'body', DARK, { segments: 8 })),
    ]; }),
    allow('rotor_hub', 'mast', 'the rotor hub turns on its mast'),
    allow('tail_hub', 'tail_fin', 'the tail rotor hub sits on the fin'),
    { op: 'gesture', kind: 'rotor_spin', mode: 'run', name: 'idle' },
  ];
  base({ type: 'helicopter', aliases: ['chopper', 'heli', 'copter', 'whirlybird'], height: 3.9,
    description: 'a chunky orange helicopter (9 m long, 3.9 m tall, 9 m rotor) on skids: cabin with a glass bubble nose and two seats, engine cowl, tail boom, cream fin and tailplane; a four-blade main rotor on bone rotor (hinge y), a tail rotor on bone tail_rotor (hinge x), a red beacon on bone beacon atop the fin; clip idle (both rotors spin as blurs, the airframe buzzes)',
    next: "make it act: gestures rotor_spin {mode:'spinup'} (start up), rotor_spin {mode:'winddown'} (shut down), hover {height:1.5} (lift off and hold), blinker {lights:['beacon'], pattern:'double'}, dust_motes {at:[0,0.3,0], radius:4} (downwash dust). render clip 'idle'.",
    ops,
    gestures: [
      { op: 'gesture', kind: 'rotor_spin', mode: 'spinup', name: 'spinup' },
      { op: 'gesture', kind: 'rotor_spin', mode: 'winddown', name: 'winddown' },
      { op: 'gesture', kind: 'hover', height: 1.5, name: 'hover' },
      { op: 'gesture', kind: 'blinker', lights: ['beacon'], pattern: 'double', name: 'strobe' },
      { op: 'gesture', kind: 'dust_motes', at: [0, 0.3, 0], radius: 4, name: 'downwash' },
    ] });
}

// =====================================================================================================
// HOT AIR BALLOON (7 m tall): a striped envelope (hollow, open at the mouth) on bone envelope, a wicker basket on bone
// basket with sandbags, four ropes, a burner on bone burner; clip float (it lifts off and bobs, the burner flames)
{
  const RED = look('#d8402f', 'cloth'), CREAMC = look('#f4cf4a', 'cloth'), WICKER = look('#c8964f', 'wood'), WEAVE = look('#9c6e35', 'wood');
  const M = 2.45; // mouth height
  const outerP = [[0.55, 0], [0.66, 0.2], [1.2, 0.85], [1.95, 1.65], [2.3, 2.4], [2.32, 3.0], [2.12, 3.6], [1.65, 4.1], [0.9, 4.45], [0, 4.55]];
  const shell = (grow, inset) => [...outerP.map(([r, h]) => [r + grow, h + (r === 0 ? grow : 0)]), ...outerP.slice().reverse().map(([r, h]) => [Math.max(0, r - inset), r === 0 ? h - inset : h])];
  const ropeEnds = [[1, 1], [1, -1], [-1, -1], [-1, 1]];
  const ops = [
    bone('root', [0, 0, 0], [0, 0.3, 0]),
    bone('basket', [0, 0.3, 0], [0, 1.0, 0], 'root'),
    bone('burner', [0, 1.75, 0], [0, 2.0, 0], 'basket'),
    bone('envelope', [0, M, 0], [0, M + 4.55, 0], 'basket'),
    // basket: hollow wicker box with weave bands and a leather rim
    box('basket_body', [0, 0.475, 0], [1.3, 0.95, 1.3], 'basket', WICKER, { chamfer: 0.05 }),
    box('basket_hollow', [0, 0.6, 0], [1.16, 0.9, 1.16], 'basket', {}),
    cut('basket_body', 'basket_hollow'),
    box('weave', [0, 0.2, 0], [1.32, 0.06, 1.32], 'basket', WEAVE, { pattern: { count: 3, step: [0, 0.25, 0] } }),
    box('weave_in', [0, 0.6, 0], [1.2, 0.9, 1.2], 'basket', {}),
    cut('weave', 'weave_in'),
    box('basket_rim', [0, 0.95, 0], [1.38, 0.1, 1.38], 'basket', look('#6b4126', 'leather'), { chamfer: 0.02 }),
    box('rim_in', [0, 0.95, 0], [1.14, 0.2, 1.14], 'basket', {}),
    cut('basket_rim', 'rim_in'),
    ...[[0.7, 0], [-0.7, 0], [0, 0.7], [0, -0.7]].map(([x, z], i) => ball(`sandbag_${i + 1}`, [x * 1.02, 0.6, z * 1.02], 0.13, 'basket', look('#a88a5c', 'cloth'), { segments: 10 })),
    // burner on four iron struts
    ...ropeEnds.map(([sx, sz], i) => cyl(`strut_${i + 1}`, [sx * 0.6, 0.97, sz * 0.6], [sx * 0.17, 1.78, sz * 0.17], 0.025, 'basket', IRON, { segments: 6 })),
    cyl('burner_can', [0, 1.72, 0], [0, 1.96, 0], 0.2, 'burner', look('#8d929b', 'steel'), { segments: 14 }),
    torus('burner_coil', [0, 1.8, 0], 'y', 0.2, 0.035, 'burner', CHROME, { segments: 16 }),
    cyl('burner_jet', [0, 1.96, 0], [0, 2.0, 0], 0.08, 'burner', IRON, { segments: 10 }),
    // ropes from the basket rim to the load ring at the mouth
    ...ropeEnds.map(([sx, sz], i) => cyl(`rope_${i + 1}`, [sx * 0.62, 0.98, sz * 0.62], [sx * 0.39, M + 0.02, sz * 0.39], 0.024, 'basket', ROPE, { segments: 6 })),
    torus('load_ring', [0, M, 0], 'y', 0.55, 0.04, 'envelope', look('#6b4126', 'leather'), { segments: 20 }),
    // envelope: a hollow shell with eight cream gores over red
    lathe('envelope_shell', [0, M, 0], [0, M + 1, 0], shell(0, 0.07), 'envelope', RED, { segments: 32 }),
    lathe('gores', [0, M, 0], [0, M + 1, 0], shell(0.018, 0.03), 'envelope', CREAMC, { segments: 8, degrees: 22.5, pattern: { count: 8, axis: 'y', center: [0, 0, 0] } }),
    cyl('crown', [0, M + 4.5, 0], [0, M + 4.6, 0], 0.35, 'envelope', look('#6b4126', 'leather'), { segments: 16 }),
    allow('rope_*', 'load_ring', 'the ropes tie to the load ring'),
    allow('rope_*', 'envelope_shell', 'the ropes tie to the envelope mouth'),
    allow('strut_*', 'burner_*', 'the struts hold the burner'),
    { op: 'gesture', kind: 'hover', name: 'float', height: 1.2, bob: 0.25, period: 4, tilt: 2 },
    { op: 'gesture', kind: 'flame', into: 'float', size: 0.11, height: 0.42 },
  ];
  base({ type: 'hot_air_balloon', aliases: ['air_balloon', 'montgolfier', 'balloon_basket'], height: 7.0,
    description: 'a hot air balloon (7 m tall): a red envelope with eight cream gores (hollow, open at the mouth) on bone envelope, a leather load ring, four ropes down to a wicker basket (1.3 m, hollow, weave bands, leather rim, four sandbags) on bone basket, a steel burner on bone burner (the flame sits on its tip, burning up into the mouth); clip float (it lifts 1.2 m and bobs gently, the burner flame flickers; loops)',
    next: "make it act: gestures flame {size:0.2, height:0.9, name:'blast'} (a big burner blast), hover {height:4} (higher), sparkle {at:'envelope.tail'}, confetti {from:'basket.tail'} (a festival launch), falling_leaves {from:[0,1.2,0], style:'petals'}. Passengers stand INSIDE the basket: floor y 0.15, x/z -0.55..0.55. render clip 'float'.",
    ops,
    gestures: [
      { op: 'gesture', kind: 'flame', size: 0.2, height: 0.9, name: 'blast' },
      { op: 'gesture', kind: 'hover', height: 4, name: 'high' },
      { op: 'gesture', kind: 'sparkle', at: 'envelope.tail', name: 'sparkle' },
      { op: 'gesture', kind: 'confetti', from: 'basket.tail', name: 'confetti' },
      { op: 'gesture', kind: 'falling_leaves', from: [0, 1.2, 0], style: 'petals', name: 'petals' },
    ] });
}

// =====================================================================================================
// SUBMARINE (10 m long): a chunky toy submarine resting on its keel: orange cigar hull with a cream stripe and glowing
// portholes, a conning tower with a two-stage periscope (slides periscope_1 / periscope_2, head on bone scope) and a
// hatch (bone hatch), cross tail fins, a three-blade propeller on bone propeller (hinge z), a lamp on the nose;
// clip cruise (the prop spins, the hull bobs, bubbles stream off the prop)
{
  const ORANGE = look('#e9772e', 'paint'), CREAMP = look('#f1e4c4', 'paint'), DARK = look('#33363d', 'metal'), TEAL = look('#2f8f9d', 'paint');
  const A = 1.25, Z0 = -4.4, Z1 = 5.0; // hull axis height, tail and nose
  const prof = [[0, 0], [0.45, 0.25], [0.85, 1.0], [1.1, 2.2], [1.15, 3.2], [1.15, 6.6], [1.05, 7.8], [0.75, 8.8], [0.35, 9.3], [0, 9.4]];
  const TW = [0, 2.65, 0.8];
  const ops = [
    bone('root', [0, 0, 0], [0, 0.3, 0]),
    bone('body', [0, A, -1], [0, A, 1], 'root'),
    bone('propeller', [0, A, -4.45], [0, A, -4.95], 'body'),
    hinge('propeller', 'z'),
    bone('periscope_1', [0, 3.0, 0.3], [0, 3.55, 0.3], 'body'),
    { op: 'set_joint', bone: 'periscope_1', type: 'slide', axis: 'y', min: 0, max: 0.55 },
    bone('periscope_2', [0, 3.3, 0.3], [0, 3.85, 0.3], 'periscope_1'),
    { op: 'set_joint', bone: 'periscope_2', type: 'slide', axis: 'y', min: 0, max: 0.45 },
    bone('scope', [0, 3.85, 0.3], [0, 4.05, 0.3], 'periscope_2'),
    hinge('scope', 'y', -170, 170),
    bone('hatch', [0, 3.32, 0.98], [0, 3.32, 1.52], 'body'),
    hinge('hatch', 'x', -110, 0),
    bone('lamp', [0, 1.62, 4.7], [0, 1.62, 4.95], 'body'),
    // hull, stripe, keel
    lathe('hull', [0, A, Z0], [0, A, Z1], prof, 'body', ORANGE, { segments: 24 }),
    lathe('stripe', [0, A, Z0], [0, A, Z1], prof.map(([r, d]) => [r ? r + 0.015 : 0, d]), 'body', CREAMP, { segments: 24 }),
    box('stripe_band', [0, A + 0.1, 0], [3, 0.24, 12], 'body', {}),
    inter('stripe', 'stripe_band'),
    box('keel', [0, 0.14, 0.3], [0.34, 0.28, 6.4], 'body', DARK, { chamfer: 0.04 }),
    // portholes
    ...[-1, 1].flatMap((s) => [
      cyl(`porthole_rim_${s > 0 ? 'L' : 'R'}`, [s * 1.0, 1.62, -2.0], [s * 1.17, 1.62, -2.0], 0.19, 'body', BRASS, { segments: 14, pattern: { count: 5, step: [0, 0, 1.2] } }),
      cyl(`porthole_glass_${s > 0 ? 'L' : 'R'}`, [s * 1.05, 1.62, -2.0], [s * 1.185, 1.62, -2.0], 0.13, 'body', look('#ffd76a', 'glow', { emissive: 'self', glow: 0.8 }), { segments: 14, pattern: { count: 5, step: [0, 0, 1.2] } }),
    ]),
    // conning tower
    box('tower', TW, [0.85, 1.4, 2.2], 'body', ORANGE, { round: 0.3 }),
    box('tower_band', [0, 3.05, 0.8], [0.88, 0.14, 2.23], 'body', TEAL, { round: 0.06 }),
    ...[-1, 1].map((s) => box(`tower_plane_${s > 0 ? 'L' : 'R'}`, [s * 0.75, 2.65, 1.3], [0.7, 0.08, 0.45], 'body', TEAL, { round: 0.03 })),
    cyl('tower_window', [0, 2.75, 1.85], [0, 2.75, 1.93], 0.14, 'body', look('#ffd76a', 'glow', { emissive: 'self', glow: 0.8 }), { segments: 12 }),
    cyl('hatch_ring', [0, 3.3, 1.25], [0, 3.33, 1.25], 0.31, 'body', DARK, { segments: 16 }),
    cyl('hatch_lid', [0, 3.33, 1.25], [0, 3.39, 1.25], 0.28, 'hatch', TEAL, { segments: 16 }),
    torus('hatch_wheel', [0, 3.44, 1.25], 'y', 0.12, 0.02, 'hatch', BRASS, { segments: 12 }),
    cyl('hatch_hub', [0, 3.38, 1.25], [0, 3.45, 1.25], 0.03, 'hatch', BRASS, { segments: 8 }),
    // periscope: two stages and a head
    cyl('periscope_tube_1', [0, 2.95, 0.3], [0, 3.6, 0.3], 0.1, 'periscope_1', DARK, { segments: 10 }),
    cyl('periscope_tube_2', [0, 3.25, 0.3], [0, 3.88, 0.3], 0.07, 'periscope_2', look('#8d929b', 'steel'), { segments: 10 }),
    box('scope_head', [0, 3.95, 0.36], [0.16, 0.18, 0.26], 'scope', DARK, { chamfer: 0.02 }),
    cyl('scope_lens', [0, 3.96, 0.48], [0, 3.96, 0.51], 0.06, 'scope', look('#7fd0ff', 'gloss', { emissive: '#4fb6ff', glow: 0.4 }), { segments: 10 }),
    // tail fins (a cross) and the propeller
    hull('rudder', [[0, A, -3.3], [0, 2.75, -3.95], [0, 2.75, -4.3], [0, A, -4.32], [0, 0.35, -4.2], [0, 0.35, -3.9]], 'body', TEAL, { radius: 0.06, segments: 8 }),
    hull('dive_planes', [[0, A, -3.3], [1.75, A, -3.95], [1.75, A, -4.3], [0, A, -4.32], [-1.75, A, -3.95], [-1.75, A, -4.3]], 'body', TEAL, { radius: 0.06, segments: 8 }),
    cone('prop_hub', [0, A, -4.38], [0, A, -4.98], 0.22, 0.06, 'propeller', BRASS, { segments: 12 }),
    box('prop_blade', [0, A + 0.5, -4.6], [0.34, 0.95, 0.07], 'propeller', BRASS, { rotation: [0, 28, 0], round: 0.02, pattern: { count: 3, axis: 'z', center: [0, A, -4.6] } }),
    ball('lamp_glass', [0, 1.62, 4.73], 0.15, 'lamp', look('#fff4c8', 'glow', { emissive: 'self', glow: 1.2 }), { segments: 10 }),
    allow('periscope_tube_*', 'tower*', 'the periscope slides up out of the tower'),
    allow('periscope_tube_1', 'periscope_tube_2', 'telescoping periscope stages'),
    allow('scope_*', 'periscope_tube_2', 'the head sits on the top stage'),
    allow('prop_hub', 'hull', 'the prop shaft leaves the hull'),
    allow('hatch_*', 'hatch_ring', 'the hatch seats in its ring'),
    allow('hatch_*', 'tower*', 'the hatch seats on the tower'),
    { op: 'add_clip', name: 'cruise', duration: 3, interp: 'smooth', keys: { propeller: spinKeys(3, -6, 12) }, moves: { body: [[0, [0, 0, 0]], [0.75, [0, 0.1, 0]], [1.5, [0, 0.14, 0]], [2.25, [0, 0.06, 0]], [3, [0, 0, 0]]] } },
    { op: 'gesture', kind: 'bubbles', into: 'cruise', from: 'propeller.tail', every: 0.4, rise: 2.5, size: 0.1 },
  ];
  base({ type: 'submarine', aliases: ['sub', 'u_boat', 'submersible'], height: 4.05,
    description: 'a chunky toy submarine (10 m long, 4 m to the periscope) resting on its keel: orange cigar hull with a cream stripe and ten glowing portholes, a conning tower with a two-stage periscope (slide bones periscope_1 / periscope_2, head on bone scope, hinge y) and a hatch on bone hatch (hinge x, 0 to -110 opens), teal cross tail fins, a three-blade brass propeller on bone propeller (hinge z), a lamp on the nose (bone lamp); clip cruise (the prop spins, the hull bobs, bubbles stream off the prop; loops)',
    next: "make it act: gestures telescope (the periscope shoots up and looks round), hatch {bone:'hatch'} (the hatch pops open), rotor_spin {rotors:['propeller'], mode:'spinup'}, bubbles {from:'propeller.tail'}, blinker {lights:['lamp'], pattern:'beacon'}, hover {height:1.5} (it swims up). render clip 'cruise'.",
    ops,
    gestures: [
      { op: 'gesture', kind: 'telescope', name: 'periscope' },
      { op: 'gesture', kind: 'hatch', bone: 'hatch', name: 'hatch' },
      { op: 'gesture', kind: 'rotor_spin', rotors: ['propeller'], mode: 'spinup', name: 'spinup' },
      { op: 'gesture', kind: 'blinker', lights: ['lamp'], pattern: 'beacon', name: 'beacon' },
      { op: 'gesture', kind: 'hover', height: 1.5, name: 'swim_up' },
    ] });
}

// =====================================================================================================
// TRAIN (8 m long): a toy steam locomotive: red boiler with brass bands, black smokebox and chimney (bone chimney),
// steam dome, a whistle (bone whistle), a cab with windows and a roof, a cowcatcher and buffer beam, a headlamp (bone
// lamp), six driving wheels and four pony wheels on hinged bones (all follow wheel_1.L) with coupling rods on bones
// rod.L / rod.R; clip chug (the wheels turn, the rods go round with them, smoke puffs from the chimney)
{
  const RED = look('#c63a2c', 'paint'), BLACK = look('#26272b', 'iron'), BRASSY = BRASS, GREEN = look('#2f6b4a', 'paint');
  const WR = 0.62, WY = 0.62, WX = 0.82, CR = 0.28, PR = 0.36;
  const drivers = [-2.0, -0.6, 0.8], ponies = [2.4, 3.2];
  const BY = 2.05; // boiler axis
  const D = 1.2;
  const wheels = [];
  const wheelOps = [];
  for (const [side, s] of [['L', 1], ['R', -1]]) {
    drivers.forEach((z, i) => wheels.push({ n: `wheel_${i + 1}.${side}`, c: [s * WX, WY, z], R: WR, w: 0.16, s, pin: true }));
    ponies.forEach((z, i) => wheels.push({ n: `pony_${i + 1}.${side}`, c: [s * WX, PR, z], R: PR, w: 0.13, s }));
  }
  for (const w of wheels) {
    wheelOps.push(bone(w.n, w.c, [w.c[0] + w.s * 0.15, w.c[1], w.c[2]], 'body'));
    wheelOps.push(w.n === 'wheel_1.L' ? hinge(w.n, 'x') : { op: 'set_joint', bone: w.n, type: 'hinge', axis: 'x', follow: { bone: 'wheel_1.L', ratio: r3(WR / w.R) } });
    wheelOps.push(...wheelX(w.n, w.c, w.R, w.w, w.n, { tyre: BLACK, rim: RED, hub: BRASSY, spokes: 8, tyreR: w.R * 0.1, spokeW: 0.05 }));
    if (w.pin) wheelOps.push(cyl(`${w.n}_crankpin`, [w.c[0] + w.s * 0.06, w.c[1] + CR, w.c[2]], [w.c[0] + w.s * 0.2, w.c[1] + CR, w.c[2]], 0.045, w.n, BRASSY, { segments: 8 }));
  }
  const rodMoves = Array.from({ length: 13 }, (_, i) => { const t = (i / 12) * D, th = (i / 12) * 2 * Math.PI; return [r3(t), [0, r3(CR * Math.cos(th) - CR), r3(CR * Math.sin(th))]]; });
  const ops = [
    bone('root', [0, 0, 0], [0, 0.3, 0]),
    bone('body', [0, 1.3, -1], [0, 1.3, 1], 'root'),
    bone('chimney', [0, 2.8, 3.25], [0, 3.95, 3.25], 'body'),
    bone('whistle', [0, 2.75, -0.75], [0, 3.15, -0.75], 'body'),
    bone('lamp', [0, 3.0, 3.42], [0, 3.0, 3.62], 'body'),
    ...[['L', 1], ['R', -1]].map(([n, s]) => bone(`rod.${n}`, [s * 1.0, WY + CR, drivers[0]], [s * 1.0, WY + CR, drivers[2]], 'body')),
    // frame, running boards, buffer beam, cowcatcher
    box('frame', [0, 0.92, 0.15], [1.24, 0.75, 6.9], 'body', BLACK),
    box('running_board', [0, 1.34, 1.25], [2.16, 0.08, 4.5], 'body', BLACK),
    box('valance', [0, 1.29, 1.25], [2.2, 0.06, 4.52], 'body', RED),
    box('buffer_beam', [0, 1.07, 3.62], [2.2, 0.36, 0.16], 'body', RED, { chamfer: 0.02 }),
    ...[-1, 1].map((s) => cyl(`buffer_${s > 0 ? 'L' : 'R'}`, [s * 0.75, 1.07, 3.7], [s * 0.75, 1.07, 3.95], 0.13, 'body', BLACK, { segments: 12 })),
    hull('cowcatcher', [...mirrorX([[1.0, 0.12, 3.68], [1.0, 0.9, 3.68]]), [0, 0.12, 4.38], [0, 0.9, 3.86]], 'body', look('#8d929b', 'steel')),
    // boiler, smokebox, chimney, domes
    cyl('boiler', [0, BY, -1.0], [0, BY, 3.0], 0.75, 'body', RED, { segments: 24 }),
    ...[-0.2, 1.0, 2.2].map((z, i) => cyl(`boiler_band_${i + 1}`, [0, BY, z], [0, BY, z + 0.1], 0.775, 'body', BRASSY, { segments: 24 })),
    cyl('smokebox', [0, BY, 2.95], [0, BY, 3.55], 0.8, 'body', BLACK, { segments: 24 }),
    cyl('smokebox_door', [0, BY, 3.55], [0, BY, 3.62], 0.62, 'body', look('#33363d', 'iron'), { segments: 20 }),
    ball('door_handle', [0, BY, 3.65], 0.07, 'body', BRASSY, { segments: 8 }),
    cyl('chimney_stack', [0, 2.6, 3.25], [0, 3.7, 3.25], 0.22, 'chimney', BLACK, { segments: 14 }),
    cone('chimney_flare', [0, 3.6, 3.25], [0, 3.95, 3.25], 0.22, 0.36, 'chimney', BLACK, { segments: 14 }),
    lathe('steam_dome', [0, 2.6, 1.6], [0, 3.6, 1.6], [[0, 0], [0.38, 0], [0.36, 0.25], [0.3, 0.45], [0.16, 0.55], [0, 0.58]], 'body', BRASSY, { segments: 18 }),
    lathe('sand_dome', [0, 2.6, 0.3], [0, 3.6, 0.3], [[0, 0], [0.3, 0], [0.28, 0.2], [0.2, 0.34], [0, 0.38]], 'body', RED, { segments: 16 }),
    cyl('whistle_pipe', [0, 2.75, -0.75], [0, 3.05, -0.75], 0.05, 'whistle', BRASSY, { segments: 8 }),
    lathe('whistle_bell', [0, 3.0, -0.75], [0, 4, -0.75], [[0, 0], [0.09, 0], [0.09, 0.14], [0.05, 0.18], [0, 0.18]], 'whistle', BRASSY, { segments: 10 }),
    // headlamp
    box('lamp_box', [0, 3.0, 3.3], [0.34, 0.32, 0.3], 'body', BLACK, { chamfer: 0.03 }),
    cyl('lamp_lens', [0, 3.0, 3.44], [0, 3.0, 3.5], 0.12, 'lamp', look('#fff4c8', 'glow', { emissive: 'self', glow: 1.3 }), { segments: 12 }),
    // steam cylinders by the pony truck
    ...[-1, 1].map((s) => cyl(`steam_cylinder_${s > 0 ? 'L' : 'R'}`, [s * 1.0, 1.02, 1.65], [s * 1.0, 1.02, 2.55], 0.23, 'body', GREEN, { segments: 14 })),
    // cab
    box('cab', [0, 2.35, -2.15], [2.1, 2.1, 2.3], 'body', GREEN, { chamfer: 0.04 }),
    box('cab_hollow', [0, 2.5, -2.3], [1.9, 2.1, 2.3], 'body', {}),
    cut('cab', 'cab_hollow'),
    ...[-1, 1].map((s) => box(`cab_side_window_${s > 0 ? 'L' : 'R'}`, [s * 1.0, 2.75, -1.75], [0.3, 0.65, 0.8], 'body', {})),
    ...[-1, 1].map((s) => cut('cab', `cab_side_window_${s > 0 ? 'L' : 'R'}`)),
    ...[-1, 1].map((s) => cyl(`cab_front_window_${s > 0 ? 'L' : 'R'}`, [s * 0.55, 2.85, -1.2], [s * 0.55, 2.85, -0.9], 0.2, 'body', {}, { segments: 12 })),
    ...[-1, 1].map((s) => cut('cab', `cab_front_window_${s > 0 ? 'L' : 'R'}`)),
    box('cab_roof', [0, 3.47, -2.15], [2.4, 0.12, 2.6], 'body', BLACK, { round: 0.05 }),
    box('cab_floor', [0, 1.36, -2.15], [2.1, 0.12, 2.3], 'body', BLACK),
    box('cab_stripe', [0, 1.95, -2.15], [2.14, 0.1, 2.34], 'body', BRASSY),
    box('cab_stripe_in', [0, 2.1, -2.3], [1.94, 0.5, 2.3], 'body', {}),
    cut('cab_stripe', 'cab_stripe_in'),
    ...wheelOps,
    ...[['L', 1], ['R', -1]].map(([n, s]) => box(`rod.${n}_bar`, [s * 1.0, WY + CR, (drivers[0] + drivers[2]) / 2], [0.07, 0.11, drivers[2] - drivers[0] + 0.16], `rod.${n}`, look('#b9c0c8', 'steel'), { chamfer: 0.015 })),
    allow('rod.*', 'wheel_*_crankpin', 'the coupling rod rides on the crank pins'),
    allow('wheel_*', 'frame', 'the axles run in the frame'),
    allow('pony_*', 'frame', 'the axles run in the frame'),
    allow('pony_*', 'steam_cylinder_*', 'the pony wheel turns under the steam cylinder'),
    { op: 'add_clip', name: 'chug', duration: D, keys: { 'wheel_1.L': spinKeys(D, 1, 12) }, moves: { 'rod.L': rodMoves, 'rod.R': rodMoves } },
    { op: 'gesture', kind: 'smoke', into: 'chug', from: 'chimney.tail', every: 0.3, color: '#4a4a50' },
  ];
  base({ type: 'train', aliases: ['locomotive', 'steam_engine', 'steam_train', 'choo_choo', 'loco'], height: 3.95,
    description: 'a toy steam locomotive (8 m long, 4 m to the chimney top): red boiler with brass bands, black smokebox and chimney (bone chimney), a brass steam dome and sand dome, a brass whistle (bone whistle), green cab with windows and a black roof, steam cylinders, a steel cowcatcher and red buffer beam, a headlamp (bone lamp); six red driving wheels (wheel_1..3.L/R) and four pony wheels (pony_1..2.L/R) on hinge-x bones that all follow wheel_1.L (+ rolls forward), steel coupling rods on bones rod.L / rod.R; clip chug (the wheels turn, the rods go round on the crank pins, coal smoke puffs from the chimney; loops)',
    next: "make it act: gestures smoke {from:'chimney.tail', color:'#e8e8ee'} (white steam smoke), steam {from:'whistle.tail', dir:[0,1,0], mode:'whoosh'} (the whistle blows), smoke_ring {from:'chimney.tail'}, blinker {lights:['lamp'], pattern:'pulse'}, tyre_tracks. render clip 'chug'.",
    ops,
    gestures: [
      { op: 'gesture', kind: 'smoke', from: 'chimney.tail', color: '#e8e8ee', name: 'steam_smoke' },
      { op: 'gesture', kind: 'steam', from: 'whistle.tail', dir: [0, 1, 0], mode: 'whoosh', name: 'whistle' },
      { op: 'gesture', kind: 'smoke_ring', from: 'chimney.tail', name: 'smoke_rings' },
      { op: 'gesture', kind: 'blinker', lights: ['lamp'], pattern: 'pulse', name: 'lamp' },
      { op: 'gesture', kind: 'tyre_tracks', name: 'tracks' },
    ] });
}

// =====================================================================================================
// UFO (5 m across): a silver flying saucer on three folding legs: a ring of coloured lights on bone ring (hinge y),
// a glass dome with a little green alien inside (bone alien), a green tractor beam cone below on bone beam; clip hover
// (it rises, the legs fold up, the light ring spins, the beam stretches to the ground)
{
  const SILVER = look('#c8ccd4', 'metal'), DARKM = look('#4a4e58', 'metal'), ALIEN = look('#7ad65a', 'skin');
  const legs = [90, 210, 330];
  const ops = [
    bone('root', [0, 0, 0], [0, 0.3, 0]),
    bone('body', [0, 1.05, 0], [0, 2.1, 0], 'root'),
    bone('ring', [0, 1.62, 0], [0, 1.9, 0], 'body'),
    hinge('ring', 'y'),
    bone('alien', [0, 2.08, 0], [0, 2.75, 0], 'body'),
    bone('beam', [0, 1.0, 0], [0, 0.05, 0], 'body'),
    lathe('saucer', [0, 0, 0], [0, 1, 0], [[0, 1.05], [0.9, 1.08], [1.6, 1.25], [2.3, 1.5], [2.5, 1.62], [2.45, 1.76], [1.9, 1.92], [1.15, 2.05], [0, 2.08]], 'body', SILVER, { segments: 32 }),
    torus('saucer_seam', [0, 1.92, 0], 'y', 1.9, 0.035, 'body', DARKM, { segments: 32 }),
    cyl('engine_glow', [0, 0.99, 0], [0, 1.07, 0], 0.75, 'body', look('#5cff8a', 'glow', { emissive: 'self', glow: 1.2 }), { segments: 20 }),
    torus('engine_ring', [0, 1.03, 0], 'y', 0.78, 0.06, 'body', DARKM, { segments: 20 }),
    // light ring
    torus('ring_band', [0, 1.62, 0], 'y', 2.44, 0.075, 'ring', DARKM, { segments: 36 }),
    ball('ring_light_a', [2.5, 1.62, 0], 0.13, 'ring', look('#ffd23a', 'glow', { emissive: 'self', glow: 1.3 }), { segments: 8, pattern: { count: 6, axis: 'y', center: [0, 1.62, 0] } }),
    ball('ring_light_b', [2.5 * Math.cos(30 * DEG), 1.62, 2.5 * Math.sin(30 * DEG)], 0.13, 'ring', look('#3ae0ff', 'glow', { emissive: 'self', glow: 1.3 }), { segments: 8, pattern: { count: 6, axis: 'y', center: [0, 1.62, 0] } }),
    // dome + alien
    ball('dome', [0, 2.0, 0], 1.0, 'body', look('#bfe8ff', 'gloss', { opacity: 0.35 }), { segments: 24 }),
    box('dome_keep', [0, 2.75, 0], [2.2, 1.5, 2.2], 'body', {}),
    inter('dome', 'dome_keep'),
    ball('dome_in', [0, 2.0, 0], 0.95, 'body', {}, { segments: 24 }),
    cut('dome', 'dome_in'),
    cone('alien_body', [0, 2.06, 0], [0, 2.35, 0], 0.26, 0.12, 'alien', ALIEN, { segments: 12 }),
    ball('alien_head', [0, 2.45, 0], 0.27, 'alien', ALIEN, { segments: 14 }),
    ...[-1, 1].map((s) => ball(`alien_eye_${s > 0 ? 'L' : 'R'}`, [s * 0.11, 2.49, 0.21], 0.085, 'alien', look('#15151a', 'gloss'), { segments: 10 })),
    ...[-1, 1].map((s) => cyl(`alien_antenna_${s > 0 ? 'L' : 'R'}`, [s * 0.08, 2.65, 0], [s * 0.14, 2.76, 0], 0.015, 'alien', ALIEN, { segments: 6 })),
    ...[-1, 1].map((s) => ball(`alien_bobble_${s > 0 ? 'L' : 'R'}`, [s * 0.145, 2.78, 0], 0.035, 'alien', look('#ff5ab4', 'glow', { emissive: 'self', glow: 0.8 }), { segments: 8 })),
    // tractor beam
    cone('beam_cone', [0, 0.99, 0], [0, 0.05, 0], 0.6, 1.0, 'beam', look('#7dff9a', 'glow', { emissive: 'self', glow: 0.9, opacity: 0.28 }), { segments: 20 }),
    // legs on hinges about their tangents
    ...legs.flatMap((a, i) => {
      const c = Math.cos(a * DEG), s = Math.sin(a * DEG), n = `leg_${i + 1}`;
      const top = [c * 0.95, 1.16, s * 0.95], foot = [c * 1.6, 0.08, s * 1.6];
      return [
        bone(n, top, foot, 'body'),
        { op: 'set_joint', bone: n, type: 'hinge', axis: P([-s, 0, c]), min: -10, max: 60 },
        cyl(`${n}_strut`, top, foot, 0.075, n, DARKM, { segments: 8 }),
        ball(`${n}_knuckle`, top, 0.11, n, SILVER, { segments: 8 }),
        cyl(`${n}_pad`, [foot[0], 0, foot[2]], [foot[0], 0.08, foot[2]], 0.22, n, DARKM, { segments: 12 }),
      ];
    }),
    allow('ring_*', 'saucer', 'the light ring runs in a groove round the rim'),
    allow('leg_*', 'saucer', 'the legs hinge in the hull'),
    allow('beam_cone', 'engine_*', 'the beam shines out of the engine'),
    allow('beam_cone', 'saucer', 'the beam shines out of the hull'),
    allow('alien_*', 'saucer', 'the alien stands on the deck'),
    allow('alien_*', 'dome', 'the alien stands under the dome'),
  ];
  const H = 1.4, LEG_FOLD = 55; // legs swung up and out under the rim (+ = outward)
  ops.push({ op: 'add_clip', name: 'hover', duration: 4, interp: 'smooth',
    moves: { body: [[0, [0, H, 0]], [1, [0, H + 0.15, 0]], [2, [0, H, 0]], [3, [0, H - 0.15, 0]], [4, [0, H, 0]]] },
    keys: { ring: spinKeys(4, 1, 8), ...Object.fromEntries(legs.map((_, i) => [`leg_${i + 1}`, [[0, LEG_FOLD], [4, LEG_FOLD]]])), body: [[0, [0, 0, 0]], [1, [1.5, 0, 1]], [2, [0, 0, 0]], [3, [-1.5, 0, -1]], [4, [0, 0, 0]]] },
    scales: { beam: [[0, [1, (0.95 + H) / 0.95, 1]], [1, [1, (0.95 + H + 0.15) / 0.95, 1]], [2, [1, (0.95 + H) / 0.95, 1]], [3, [1, (0.95 + H - 0.15) / 0.95, 1]], [4, [1, (0.95 + H) / 0.95, 1]]] } });
  base({ type: 'ufo', aliases: ['flying_saucer', 'saucer', 'spaceship_saucer'], height: 2.95,
    description: 'a silver flying saucer (5 m across, 2.95 m tall) on three folding legs (bones leg_1..3, hinges about their tangents, + swings the foot out and up, 0..60): a ring of yellow and cyan lights on bone ring (hinge y), a glass dome with a little green alien inside (bone alien), a glowing engine underneath and a green see-through tractor beam cone on bone beam (a leaf: scale it to stretch it); everything rides bone body; clip hover (it hangs 1.4 m up and bobs, legs folded, the light ring spins, the beam stretches to the ground; loops)',
    next: "make it act: gestures spin {bone:'ring', axis:'y', period:0.8} (lights whirl fast), orbit {count:4, shape:'orb', glow:0.8}, sparkle {at:'alien.tail'}, blinker {at:{at:'body.tail', offset:[0,0.9,0]}, pattern:'beacon', color:'#5cff8a'}, hover {height:2}. render clip 'hover'.",
    ops,
    gestures: [
      { op: 'gesture', kind: 'spin', bone: 'ring', axis: 'y', period: 0.8, name: 'whirl' },
      { op: 'gesture', kind: 'orbit', count: 4, shape: 'orb', glow: 0.8, name: 'orbs' },
      { op: 'gesture', kind: 'sparkle', at: 'alien.tail', name: 'sparkle' },
      { op: 'gesture', kind: 'blinker', at: { at: 'body.tail', offset: [0, 0.9, 0] }, pattern: 'beacon', color: '#5cff8a', name: 'beacon' },
      { op: 'gesture', kind: 'hover', height: 2, name: 'hover_high' },
    ] });
}

// =====================================================================================================
// BICYCLE (1.7 m long): a classic diamond-frame bike: red frame, spoked wheels on hinged bones, handlebar and fork on
// bone handlebar (steers about the head tube), cranks on bone crank with pedals (pedal.L/R follow -1 so they stay level),
// chainring, chain, leather saddle, a lamp and a kickstand; clip ride (wheels and cranks turn)
{
  const FRAME = look('#d23b2e', 'paint'), DARK = look('#2d3038', 'metal'), SADDLE = look('#6b3f22', 'leather');
  const Rw = 0.34, BB = [0, 0.3, -0.06], S = [0, 0.86, -0.22], HT = [0, 0.92, 0.36], HB = [0, 0.74, 0.42], HR = [0, Rw, -0.52], HF = [0, Rw, 0.553];
  const tube = (n, a, b, r, bn, lk) => cyl(n, a, b, r, bn, lk, { segments: 10 });
  const off = (p, dx) => [p[0] + dx, p[1], p[2]];
  const ops = [
    bone('root', [0, 0, 0], [0, 0.1, 0]),
    bone('frame', BB, S, 'root'),
    bone('handlebar', HB, HT, 'frame'),
    { op: 'set_joint', bone: 'handlebar', type: 'hinge', axis: 'roll', min: -45, max: 45 },
    bone('wheel_front', HF, off(HF, 0.12), 'handlebar'),
    hinge('wheel_front', 'x'),
    bone('wheel_rear', HR, off(HR, 0.12), 'frame'),
    { op: 'set_joint', bone: 'wheel_rear', type: 'hinge', axis: 'x', follow: { bone: 'wheel_front' } },
    bone('crank', BB, off(BB, -0.12), 'frame'),
    hinge('crank', 'x'),
    bone('pedal.L', [0.15, 0.13, -0.06], [0.22, 0.13, -0.06], 'crank'),
    bone('pedal.R', [-0.15, 0.47, -0.06], [-0.22, 0.47, -0.06], 'crank'),
    ...['L', 'R'].map((n) => ({ op: 'set_joint', bone: `pedal.${n}`, type: 'hinge', axis: 'x', follow: { bone: 'crank', ratio: -1 } })),
    bone('lamp', [0, 0.9, 0.44], [0, 0.9, 0.52], 'handlebar'),
    // frame tubes
    tube('top_tube', S, HT, 0.024, 'frame', FRAME),
    tube('down_tube', BB, HB, 0.028, 'frame', FRAME),
    tube('seat_tube', BB, [0, 0.9, -0.2315], 0.026, 'frame', FRAME),
    tube('head_tube', [0, 0.71, 0.43], [0, 0.95, 0.35], 0.032, 'frame', FRAME),
    ...[-1, 1].flatMap((s) => [tube(`chain_stay_${s > 0 ? 'L' : 'R'}`, off(BB, s * 0.03), off(HR, s * 0.05), 0.015, 'frame', FRAME), tube(`seat_stay_${s > 0 ? 'L' : 'R'}`, off(S, s * 0.02), off(HR, s * 0.05), 0.014, 'frame', FRAME)]),
    cyl('bb_shell', [-0.05, BB[1], BB[2]], [0.05, BB[1], BB[2]], 0.035, 'frame', DARK, { segments: 12 }),
    tube('seat_post', [0, 0.86, -0.22], [0, 0.95, -0.246], 0.017, 'frame', CHROME),
    hull('saddle', [[0, 0.965, -0.1], [0, 0.985, -0.32], ...mirrorX([[0.035, 0.96, -0.14], [0.09, 0.97, -0.29], [0.08, 0.99, -0.33], [0.05, 0.95, -0.3]])], 'frame', SADDLE, { radius: 0.022, segments: 8 }),
    // kickstand on the left
    tube('kickstand', [0.045, 0.32, -0.3], [0.17, 0.02, -0.42], 0.012, 'frame', DARK),
    cyl('kickstand_foot', [0.17, 0, -0.42], [0.17, 0.025, -0.42], 0.03, 'frame', DARK, { segments: 8 }),
    // fork, stem, bars, grips, lamp, bell
    ...[-1, 1].map((s) => tube(`fork_${s > 0 ? 'L' : 'R'}`, [s * 0.04, 0.72, 0.427], off(HF, s * 0.04), 0.015, 'handlebar', CHROME)),
    box('fork_crown', [0, 0.71, 0.43], [0.13, 0.04, 0.06], 'handlebar', CHROME, { chamfer: 0.008 }),
    tube('stem', [0, 0.94, 0.355], [0, 1.0, 0.31], 0.019, 'handlebar', CHROME),
    tube('handlebar_bar', [-0.29, 1.0, 0.27], [0.29, 1.0, 0.27], 0.016, 'handlebar', CHROME),
    ...[-1, 1].map((s) => tube(`bar_rise_${s > 0 ? 'L' : 'R'}`, [s * 0.07, 1.0, 0.31], [s * 0.18, 1.0, 0.27], 0.016, 'handlebar', CHROME)),
    tube('bar_center', [-0.07, 1.0, 0.31], [0.07, 1.0, 0.31], 0.016, 'handlebar', CHROME),
    ...[-1, 1].map((s) => tube(`grip_${s > 0 ? 'L' : 'R'}`, [s * 0.2, 1.0, 0.27], [s * 0.31, 1.0, 0.27], 0.024, 'handlebar', look('#6b3f22', 'leather'))),
    lathe('bell', [0.12, 1.016, 0.27], [0.12, 1.07, 0.27], [[0, 0], [0.028, 0], [0.026, 0.02], [0.012, 0.035], [0, 0.038]], 'handlebar', CHROME, { segments: 12 }),
    box('lamp_bracket', [0, 0.92, 0.395], [0.03, 0.03, 0.08], 'handlebar', DARK),
    cyl('lamp_body', [0, 0.9, 0.42], [0, 0.9, 0.5], 0.045, 'handlebar', CHROME, { segments: 12 }),
    cyl('lamp_glass', [0, 0.9, 0.495], [0, 0.9, 0.51], 0.036, 'lamp', look('#fff4c8', 'glow', { emissive: 'self', glow: 1.1 }), { segments: 12 }),
    // wheels
    ...wheelX('wheel_front', HF, Rw, 0.045, 'wheel_front', { tyre: RUBBER, rim: CHROME, hub: DARK, spokes: 12, tyreR: 0.028, spokeW: 0.008, hubR: 0.028 }),
    ...wheelX('wheel_rear', HR, Rw, 0.045, 'wheel_rear', { tyre: RUBBER, rim: CHROME, hub: DARK, spokes: 12, tyreR: 0.028, spokeW: 0.008, hubR: 0.028 }),
    cyl('sprocket', [-0.06, HR[1], HR[2]], [-0.045, HR[1], HR[2]], 0.05, 'wheel_rear', DARK, { segments: 12 }),
    // cranks, chainring, pedals, chain
    cyl('chainring', [-0.07, BB[1], BB[2]], [-0.055, BB[1], BB[2]], 0.1, 'crank', CHROME, { segments: 18 }),
    box('crank_arm_L', [0.075, BB[1] - 0.085, BB[2]], [0.02, 0.2, 0.035], 'crank', CHROME, { chamfer: 0.005 }),
    box('crank_arm_R', [-0.085, BB[1] + 0.085, BB[2]], [0.02, 0.2, 0.035], 'crank', CHROME, { chamfer: 0.005 }),
    box('pedal_L_block', [0.16, 0.13, -0.06], [0.1, 0.025, 0.07], 'pedal.L', DARK, { chamfer: 0.006 }),
    box('pedal_R_block', [-0.17, 0.47, -0.06], [0.1, 0.025, 0.07], 'pedal.R', DARK, { chamfer: 0.006 }),
    cyl('pedal_L_spindle', [0.085, 0.13, -0.06], [0.11, 0.13, -0.06], 0.008, 'pedal.L', CHROME, { segments: 6 }),
    cyl('pedal_R_spindle', [-0.095, 0.47, -0.06], [-0.12, 0.47, -0.06], 0.008, 'pedal.R', CHROME, { segments: 6 }),
    tube('chain_top', [-0.0625, BB[1] + 0.1, BB[2]], [-0.0525, HR[1] + 0.05, HR[2]], 0.007, 'frame', DARK),
    tube('chain_bottom', [-0.0625, BB[1] - 0.1, BB[2]], [-0.0525, HR[1] - 0.05, HR[2]], 0.007, 'frame', DARK),
    allow('chain_*', 'chainring', 'the chain wraps the chainring'),
    allow('chain_*', 'sprocket', 'the chain wraps the sprocket'),
    allow('wheel_*', '*stay*', 'the axle sits in the dropouts'),
    allow('wheel_front*', 'fork_*', 'the axle sits in the fork ends'),
    allow('crank_*', 'bb_shell', 'the cranks turn in the bottom bracket'),
    allow('chainring', 'bb_shell', 'the chainring turns on the bottom bracket'),
    allow('chainring', 'chain_stay_R', 'the chainring sits by the chain stay'),
    allow('pedal_*', 'crank_arm_*', 'the pedal spindle screws into the crank'),
    allow('handlebar*', 'head_tube', 'the steerer turns in the head tube'),
    allow('fork_*', 'head_tube', 'the steerer turns in the head tube'),
    allow('fork_crown', 'down_tube', 'the fork crown sits under the head tube'),
    allow('stem', '*_tube', 'the stem turns in the head tube'),
    { op: 'add_clip', name: 'ride', duration: 1.6, keys: { wheel_front: spinKeys(1.6, 2.5, 20), crank: spinKeys(1.6, 1, 8) } },
  ];
  base({ type: 'bicycle', aliases: ['bike', 'push_bike', 'pushbike', 'cycle'], height: 1.07,
    description: 'a classic bicycle (1.7 m long, 1.07 m to the bell) standing on a kickstand: red diamond frame (bone frame), 12-spoke wheels on bones wheel_front / wheel_rear (hinge x, the rear follows the front; + rolls forward), fork, chrome handlebar with leather grips, a bell and a front lamp on bone handlebar (hinge about the head tube, -45..45 steers), cranks and chainring on bone crank (hinge x) with pedals on bones pedal.L / pedal.R (they counter-turn to stay level), chain, leather saddle (top y 0.99, z -0.25); clip ride (wheels and cranks turn; loops)',
    next: "make it act: gestures tyre_tracks (rolling along in the dirt), skid (a skid stop), blinker {lights:['lamp'], pattern:'blink'}, confetti {from:'handlebar.tail'}. A rider sits on the saddle (y 0.99, z -0.25), hands on the grips (x +-0.26, y 1.0, z 0.27), feet on pedal.L / pedal.R. render clip 'ride'.",
    ops,
    gestures: [
      { op: 'gesture', kind: 'tyre_tracks', name: 'tracks' },
      { op: 'gesture', kind: 'skid', name: 'skid' },
      { op: 'gesture', kind: 'blinker', lights: ['lamp'], pattern: 'blink', name: 'lamp_blink' },
      { op: 'gesture', kind: 'confetti', from: 'handlebar.tail', name: 'confetti' },
    ] });
}

// =====================================================================================================
// TRACTOR (3.5 m long): a chunky farm tractor: orange hood and fenders, big rear wheels with tread lugs, small front
// wheels (all on hinged bones following wheel_rear.L), a roll-bar canopy, seat and steering wheel (bone steering), an
// exhaust stack (bone exhaust), headlamps lamp.L / lamp.R; clips idle (the engine ticks over, puffs from the stack)
// and drive (the wheels roll, the stack chuffs)
{
  const ORANGE = look('#e8742a', 'paint'), CREAMP = look('#efe3c2', 'paint'), DARK = look('#30333a', 'metal'), TYRE = look('#232427', 'rubber');
  const RR = 0.75, FR = 0.42, RZ = -0.75, FZ = 1.25;
  const wheel = (n, c, R, w, s) => {
    const x0 = c[0] - w / 2, x1 = c[0] + w / 2, Rt = R - 0.05;
    return [
      bone(n, c, [c[0] + s * 0.2, c[1], c[2]], 'body'),
      lathe(`${n}_tyre`, [x0, c[1], c[2]], [x1, c[1], c[2]], [[R * 0.55, 0], [Rt - 0.04, 0], [Rt, 0.05], [Rt, w - 0.05], [Rt - 0.04, w], [R * 0.55, w]], n, TYRE, { segments: 28 }),
      box(`${n}_lug`, [c[0], c[1] + R - 0.03, c[2]], [w * 0.92, 0.06, R * 0.2], n, TYRE, { pattern: { count: 16, axis: 'x', center: P(c) } }),
      lathe(`${n}_rim`, [c[0] - s * w * 0.2, c[1], c[2]], [c[0] + s * w * 0.35, c[1], c[2]], [[0, 0], [R * 0.56, 0], [R * 0.56, w * 0.55], [R * 0.3, w * 0.55], [R * 0.2, w * 0.4], [0, w * 0.4]], n, CREAMP, { segments: 20 }),
      cyl(`${n}_hubcap`, [c[0] + s * w * 0.3, c[1], c[2]], [c[0] + s * (w * 0.3 + 0.06), c[1], c[2]], R * 0.16, n, DARK, { segments: 12 }),
      ball(`${n}_nut`, [c[0] + s * w * 0.32, c[1] + R * 0.3, c[2]], R * 0.04, n, DARK, { segments: 6, pattern: { count: 6, axis: 'x', center: P(c) } }),
    ];
  };
  const SC = [0, 1.75, -0.35], SD = [0, 0.82, 0.57]; // steering wheel centre, column direction (up and back)
  const ops = [
    bone('root', [0, 0, 0], [0, 0.3, 0]),
    bone('body', [0, 1.0, -0.4], [0, 1.0, 0.6], 'root'),
    bone('exhaust', [0.24, 1.62, 1.35], [0.24, 2.4, 1.35], 'body'),
    bone('steering', [0, 1.2, 0.05], SC, 'body'),
    { op: 'set_joint', bone: 'steering', type: 'hinge', axis: 'roll', min: -540, max: 540 },
    bone('lamp.L', [0.3, 1.4, 1.9], [0.3, 1.4, 2.02], 'body'),
    bone('lamp.R', [-0.3, 1.4, 1.9], [-0.3, 1.4, 2.02], 'body'),
    ...wheel('wheel_rear.L', [0.86, RR, RZ], RR, 0.44, 1),
    ...wheel('wheel_rear.R', [-0.86, RR, RZ], RR, 0.44, -1),
    ...wheel('wheel_front.L', [0.72, FR, FZ], FR, 0.26, 1),
    ...wheel('wheel_front.R', [-0.72, FR, FZ], FR, 0.26, -1),
    hinge('wheel_rear.L', 'x'),
    { op: 'set_joint', bone: 'wheel_rear.R', type: 'hinge', axis: 'x', follow: { bone: 'wheel_rear.L' } },
    ...['L', 'R'].map((n) => ({ op: 'set_joint', bone: `wheel_front.${n}`, type: 'hinge', axis: 'x', follow: { bone: 'wheel_rear.L', ratio: r3(RR / FR) } })),
    // chassis, engine, hood, grille, lamps
    box('engine_block', [0, 0.82, 0.95], [0.6, 0.5, 1.9], 'body', DARK, { chamfer: 0.03 }),
    box('front_axle', [0, FR, FZ], [1.2, 0.16, 0.18], 'body', DARK, { chamfer: 0.02 }),
    box('axle_mount', [0, 0.6, FZ], [0.3, 0.36, 0.22], 'body', DARK),
    box('hood', [0, 1.3, 1.02], [0.86, 0.62, 1.75], 'body', ORANGE, { round: 0.08 }),
    box('hood_stripe', [0, 1.3, 1.02], [0.88, 0.08, 1.77], 'body', CREAMP, { round: 0.03 }),
    box('grille', [0, 1.2, 1.9], [0.72, 0.66, 0.06], 'body', DARK, { chamfer: 0.02 }),
    box('grille_bar', [0, 0.97, 1.935], [0.62, 0.035, 0.03], 'body', CHROME, { pattern: { count: 6, step: [0, 0.09, 0] } }),
    ...[-1, 1].flatMap((s) => [
      cyl(`lamp_${s > 0 ? 'L' : 'R'}_body`, [s * 0.3, 1.4, 1.86], [s * 0.3, 1.4, 1.97], 0.08, 'body', CHROME, { segments: 12 }),
      cyl(`lamp_${s > 0 ? 'L' : 'R'}_glass`, [s * 0.3, 1.4, 1.96], [s * 0.3, 1.4, 1.99], 0.065, `lamp.${s > 0 ? 'L' : 'R'}`, look('#fff4c8', 'glow', { emissive: 'self', glow: 1.1 }), { segments: 12 }),
    ]),
    // exhaust stack and air intake
    cyl('exhaust_pipe', [0.24, 1.58, 1.35], [0.24, 2.3, 1.35], 0.055, 'exhaust', DARK, { segments: 10 }),
    cyl('exhaust_cap', [0.24, 2.3, 1.35], [0.24, 2.4, 1.35], 0.075, 'exhaust', CHROME, { segments: 10 }),
    cyl('air_intake', [-0.24, 1.58, 1.15], [-0.24, 1.95, 1.15], 0.07, 'body', DARK, { segments: 10 }),
    ball('air_cap', [-0.24, 1.97, 1.15], 0.1, 'body', CHROME, { segments: 10 }),
    // rear body, fenders, seat, steering, canopy
    box('rear_housing', [0, 0.9, -0.6], [0.9, 0.62, 1.4], 'body', DARK, { chamfer: 0.04 }),
    cyl('rear_axle', [-0.64, RR, RZ], [0.64, RR, RZ], 0.14, 'body', DARK, { segments: 12 }),
    box('footplate', [0, 1.22, -0.45], [1.18, 0.06, 1.1], 'body', DARK),
    ...[-1, 1].flatMap((s) => { const n = s > 0 ? 'L' : 'R'; return [
      box(`fender_${n}`, [s * 0.86, 1.6, RZ], [0.54, 0.07, 1.2], 'body', ORANGE, { round: 0.03 }),
      box(`fender_lip_${n}`, [s * 0.86, 1.42, RZ + 0.6], [0.54, 0.38, 0.07], 'body', ORANGE, { round: 0.03, rotation: [-25, 0, 0] }),
      box(`fender_wall_${n}`, [s * 0.6, 1.39, RZ], [0.04, 0.46, 1.1], 'body', ORANGE),
      box(`step_${n}`, [s * 0.65, 0.98, -0.02], [0.1, 0.05, 0.3], 'body', DARK),
    ]; }),
    box('seat_base', [0, 1.38, -0.85], [0.42, 0.3, 0.38], 'body', DARK),
    box('seat', [0, 1.56, -0.85], [0.5, 0.1, 0.46], 'body', look('#3b3e45', 'leather'), { round: 0.04 }),
    box('seat_back', [0, 1.82, -1.09], [0.5, 0.46, 0.1], 'body', look('#3b3e45', 'leather'), { round: 0.04, rotation: [-10, 0, 0] }),
    box('dash', [0, 1.45, 0.08], [0.6, 0.45, 0.16], 'body', DARK, { chamfer: 0.03 }),
    cyl('steering_column', [0, 1.3, 0.05], SC, 0.035, 'body', DARK, { segments: 8 }),
    lathe('steering_wheel', SC, [SC[0] + SD[0] * 0.1, SC[1] + SD[1] * 0.1, SC[2] - SD[2] * 0.1], circle(0.19, 0.022, 8), 'steering', DARK, { segments: 18 }),
    box('steering_spoke', SC, [0.38, 0.03, 0.03], 'steering', DARK, { rotation: [-35, 0, 0] }),
    ...[-1, 1].flatMap((s) => [-1.3, -0.15].map((z, k) => cyl(`roll_post_${s > 0 ? 'L' : 'R'}${k + 1}`, [s * 0.6, 1.62, z], [s * 0.6, 2.55, z], 0.04, 'body', DARK, { segments: 8 }))),
    box('canopy', [0, 2.6, -0.72], [1.45, 0.1, 1.5], 'body', CREAMP, { round: 0.04 }),
    box('hitch', [0, 0.72, -1.38], [0.3, 0.14, 0.24], 'body', DARK, { chamfer: 0.02 }),
    allow('wheel_*', 'rear_axle', 'the wheels turn on the axle'),
    allow('wheel_front*', 'front_axle', 'the wheels turn on the axle'),
    allow('steering*', 'dash', 'the column rises out of the dash'),
    allow('steering*', 'steering_column', 'the wheel turns on its column'),
    allow('exhaust_*', 'hood', 'the stack comes out of the hood'),
    { op: 'gesture', kind: 'engine_idle', name: 'idle', exhaust: 'exhaust.tail' },
    { op: 'add_clip', name: 'drive', duration: 2, keys: { 'wheel_rear.L': spinKeys(2, 1, 8), steering: [[0, 0], [0.5, 20], [1.5, -20], [2, 0]] } },
    { op: 'gesture', kind: 'exhaust', into: 'drive' },
  ];
  base({ type: 'tractor', aliases: ['farm_tractor', 'farmtractor'], height: 2.65,
    description: 'a chunky farm tractor (3.5 m long, 2.65 m to the canopy): orange hood with a cream stripe, grille and chrome headlamps (bones lamp.L / lamp.R), big rear wheels with tread lugs and cream rims (bones wheel_rear.L/R) and small front wheels (wheel_front.L/R), all hinge x following wheel_rear.L (+ rolls forward), orange fenders, a seat, a steering wheel on bone steering (turns about its column), a roll-bar canopy, an exhaust stack on bone exhaust, a tow hitch; clips idle (the engine ticks over and rumbles, smoke puffs from the stack; loops) and drive (the wheels roll, the steering wheel turns, the stack chuffs; loops)',
    next: "make it act: gestures engine_start (it cranks, catches and idles), exhaust {backfire:3}, tyre_tracks {ground:'mud'}, burnout (stuck in the mud), blinker {lights:['lamp.L','lamp.R'], pattern:'alternate'}. A driver sits on the seat (y 1.62, z -0.85) with hands on the steering wheel (centre [0,1.75,-0.35]). render clip 'idle' or 'drive'.",
    ops,
    gestures: [
      { op: 'gesture', kind: 'engine_start', name: 'start' },
      { op: 'gesture', kind: 'exhaust', backfire: 3, name: 'backfire' },
      { op: 'gesture', kind: 'tyre_tracks', ground: 'mud', name: 'tracks' },
      { op: 'gesture', kind: 'burnout', name: 'burnout' },
      { op: 'gesture', kind: 'blinker', lights: ['lamp.L', 'lamp.R'], pattern: 'alternate', name: 'hazards' },
    ] });
}

await run();
