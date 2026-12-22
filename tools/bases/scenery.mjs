// Shipped scenery bases: oak_tree, pine_tree, bush, rock, flower, sunflower, cactus, well, windmill, lighthouse, house,
// tent, fountain.  node scenery.mjs [--write] [--only=well,tent]
import { base, run } from './lib.mjs';

// ---------- helpers ----------
const r3 = (v) => Math.round(v * 10000) / 10000;
const P = (a) => a.map(r3);
const bone = (name, head, tail, parent, extra = {}) => ({ op: 'add_bone', name, head: P(head), tail: P(tail), ...(parent ? { parent } : {}), ...extra });
const hinge = (b, axis, min, max, extra = {}) => ({ op: 'set_joint', bone: b, type: 'hinge', axis, min, max, ...extra });
const look = (color, material, extra = {}) => ({ color, material, ...extra });
const box = (name, center, size, b, lk, extra = {}) => ({ op: 'add_solid', name, kind: 'box', center: P(center), size: P(size), bone: b, ...lk, ...extra });
const cyl = (name, from, to, radius, b, lk, extra = {}) => ({ op: 'add_solid', name, kind: 'cylinder', from: P(from), to: P(to), radius: r3(radius), bone: b, ...lk, ...extra });
const cone = (name, from, to, radius, tipRadius, b, lk, extra = {}) => ({ op: 'add_solid', name, kind: 'cone', from: P(from), to: P(to), radius: r3(radius), tipRadius: r3(tipRadius), bone: b, ...lk, ...extra });
const ball = (name, center, radius, b, lk, extra = {}) => ({ op: 'add_solid', name, kind: 'sphere', center: P(center), radius: r3(radius), bone: b, ...lk, ...extra });
const lathe = (name, from, to, profile, b, lk, extra = {}) => ({ op: 'add_solid', name, kind: 'revolve', from: P(from), to: P(to), profile: profile.map(P), bone: b, ...lk, ...extra });
const hull = (name, points, b, lk, extra = {}) => ({ op: 'add_solid', name, kind: 'hull', points: points.map(P), bone: b, ...lk, ...extra });
const slab = (name, center, profile, depth, b, lk, extra = {}) => ({ op: 'add_solid', name, kind: 'extrude', center: P(center), profile: profile.map(P), depth: r3(depth), bone: b, ...lk, ...extra });
const cut = (target, tool) => ({ op: 'boolean', target, tool, mode: 'subtract' });
const allow = (a, b, why) => ({ op: 'allow_overlap', a, b, why });
const AX = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] };
const circle = (R, r, n = 10) => Array.from({ length: n }, (_, i) => { const a = (i / n) * 2 * Math.PI; return [R + r * Math.cos(a), r * Math.sin(a)]; });
const torus = (name, center, axis, R, r, b, lk, extra = {}) => lathe(name, center, center.map((v, i) => v + AX[axis][i] * 0.1), circle(R, r), b, lk, { segments: 20, ...extra });
function halfRing(name, center, axis, R, r, keepDir, b, lk, extra = {}) {
  const s = (R + r) * 2.4, c = center.map((v, i) => v - keepDir[i] * s / 2);
  return [torus(name, center, axis, R, r, b, lk, extra), box(`${name}_cut`, c, [s, s, s], b, {}), cut(name, `${name}_cut`)];
}
// vectors
const add = (a, b) => a.map((v, i) => v + b[i]);
const sub = (a, b) => a.map((v, i) => v - b[i]);
const mul = (a, s) => a.map((v) => v * s);
const lerp = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a) => Math.hypot(...a);
const norm = (a) => mul(a, 1 / len(a));
const D2R = Math.PI / 180;
function rng(seed) { let s = seed >>> 0; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; }
// a flat leaf / petal: a rounded hull from base h to tip t, half-width w across `across` (a direction), thickness 2*th
function blade(name, h, t, w, th, across, b, lk, extra = {}) {
  const d = sub(t, h), s = mul(norm(across), w);
  const m1 = add(h, mul(d, 0.35)), m2 = add(h, mul(d, 0.65));
  return hull(name, [h, add(m1, mul(s, 0.85)), sub(m1, mul(s, 0.85)), add(m2, mul(s, 0.75)), sub(m2, mul(s, 0.75)), t], b, lk, { radius: th, segments: 6, ...extra });
}
// a stem / trunk of rigid segments along a chain of bones: a cone per bone, a ball at each inner joint (on the child)
function stemParts(prefix, bones, J, R, lk, segments = 8) {
  const ops = [];
  for (let i = 0; i < bones.length; i++) {
    ops.push(cone(`${prefix}_${i + 1}`, J[i], J[i + 1], R[i], R[i + 1], bones[i], lk, { segments }));
    if (i > 0) ops.push(ball(`${prefix}_joint_${i}`, J[i], R[i], bones[i], lk, { segments }));
  }
  return ops;
}
const chain = (prefix, J, parent) => J.slice(0, -1).map((h, i) => bone(`${prefix}_${i + 1}`, h, J[i + 1], i ? `${prefix}_${i}` : parent));

// ---------- palette ----------
const BARK = look('#7a5232', 'wood'), BARKD = look('#5e3d22', 'wood');
const LEAF1 = look('#5b9a3c', 'matte'), LEAF2 = look('#4a8532', 'matte'), LEAF3 = look('#72b04a', 'matte');
const WOOD = look('#8a5a2b', 'wood'), DARKWOOD = look('#5e3b1a', 'wood'), LIGHTWOOD = look('#b07a43', 'wood');
const STONE = look('#7e7f7c', 'stone'), STONE2 = look('#6c6d6a', 'stone'), STONEL = look('#b4aea2', 'stone');
const IRON = look('#3e4148', 'iron'), GOLD = look('#d9a63c', 'gold');
const WATER = look('#3d8fc4', 'gloss', { rough: 0.05 });

// =====================================================================================================
// OAK TREE (5 m): chunky faceted trunk on a 3-bone chain (trunk_1..3) with root flares, three branches, a round crown of
// leafy clumps on bone canopy (tail = crown centre); clip idle (sways in the wind)
{
  const J = [[0, 0, 0], [0.03, 1.15, 0], [0.1, 2.05, 0.02], [0.06, 2.85, 0.05]];
  const R = [0.36, 0.3, 0.25, 0.19];
  const clumps = [
    [[0.05, 3.95, 0.05], 1.05, LEAF1], [[1.05, 3.55, 0.3], 0.82, LEAF2], [[-1.05, 3.6, 0.2], 0.86, LEAF1], [[0.3, 3.45, 1.0], 0.82, LEAF3],
    [[-0.3, 3.62, -0.98], 0.84, LEAF2], [[0.8, 4.2, -0.6], 0.68, LEAF3], [[-0.7, 4.25, 0.6], 0.7, LEAF3], [[0.85, 3.3, -0.8], 0.62, LEAF1],
    [[-0.85, 3.25, -0.4], 0.6, LEAF3], [[-0.45, 3.2, 0.75], 0.6, LEAF2],
  ];
  const ops = [
    bone('root', [0, 0, 0], [0, 0.15, 0]),
    ...chain('trunk', J, 'root'),
    bone('branch.L', [0.04, 1.8, 0.02], [-1.0, 2.95, 0.25], 'trunk_2'),
    bone('branch.R', [0.1, 2.3, 0.02], [1.05, 3.2, -0.25], 'trunk_3'),
    bone('branch_back', [0.08, 2.5, 0.03], [0.15, 3.3, -0.95], 'trunk_3'),
    bone('canopy', J[3], [0.05, 3.75, 0.05], 'trunk_3'),
    ...stemParts('trunk', ['trunk_1', 'trunk_2', 'trunk_3'], [J[0], J[1], J[2], [0.05, 3.2, 0.05]], R, BARK, 9),
    ...[20, 92, 164, 236, 308].map((a, i) => { const c = Math.cos(a * D2R), s = Math.sin(a * D2R); return hull(`root_flare_${i + 1}`, [[c * 0.2, 0.5, s * 0.2], [c * 0.45, 0.11, s * 0.45], [c * 0.7, 0.09, s * 0.7]], 'root', BARKD, { radius: 0.09, segments: 7 }); }),
    cone('branch_L', [0.04, 1.8, 0.02], [-1.0, 2.95, 0.25], 0.13, 0.07, 'branch.L', BARK, { segments: 7 }),
    cone('branch_R', [0.1, 2.3, 0.02], [1.05, 3.2, -0.25], 0.12, 0.065, 'branch.R', BARK, { segments: 7 }),
    cone('branch_back', [0.08, 2.5, 0.03], [0.15, 3.3, -0.95], 0.11, 0.06, 'branch_back', BARK, { segments: 7 }),
    cyl('knothole', [0.055, 1.45, 0.24], [0.055, 1.45, 0.31], 0.075, 'trunk_2', look('#3a2716', 'wood'), { segments: 8 }),
    ...clumps.map(([c, r, lk], i) => ball(`crown_${i + 1}`, c, r, 'canopy', lk, { segments: 10 })),
    allow('trunk_*', '*', 'trunk segments, flares and branches grow out of one another'),
    allow('branch_*', 'crown_*', 'branches reach into the leafy crown'),
    { op: 'gesture', kind: 'sway', name: 'idle', wind: [1, 0, 0.3], amount: 0.35 },
  ];
  base({ type: 'oak_tree', aliases: ['oak', 'tree', 'deciduous_tree', 'shade_tree'], height: 5,
    description: 'a big round oak tree (5 m): a chunky faceted trunk on bones trunk_1..3 with root flares and a knothole, three branches (branch.L, branch.R, branch_back), a round crown of ten leafy clumps on bone canopy (tail = crown centre, ~1.9 m across); clip idle (the tree sways in the wind, a gust once a loop)',
    next: "make it act: gestures falling_leaves (autumn leaves drop from the canopy; style:'petals' for blossom, style:'snow'), fireflies {at:'canopy.tail', radius:2.5}, sway {wind:[1,0,0], amount:0.8} (a storm), poof. Recolour the crown: edit_solid {name:'crown_1', set:{color}} (crown_1..crown_10). render clip 'idle' to see it.",
    ops,
    gestures: [
      { op: 'gesture', kind: 'falling_leaves', name: 'autumn' },
      { op: 'gesture', kind: 'falling_leaves', style: 'snow', name: 'snowfall' },
      { op: 'gesture', kind: 'fireflies', at: 'canopy.tail', radius: 2.5, name: 'fireflies' },
      { op: 'gesture', kind: 'sway', wind: [1, 0, 0], amount: 0.8, name: 'storm' },
      { op: 'gesture', kind: 'poof', name: 'poof' },
    ] });
}

// =====================================================================================================
// PINE TREE (6 m): a straight trunk on trunk_1..4 with five stacked needle cones (tiers) riding the trunk bones, the
// middle tier on bone canopy; clip idle (sways)
{
  const J = [[0, 0, 0], [0, 1.5, 0], [0, 3.0, 0], [0, 4.4, 0], [0, 5.6, 0]];
  const R = [0.22, 0.18, 0.13, 0.085, 0.04];
  const PINE1 = look('#2f6b3a', 'matte'), PINE2 = look('#3a7d44', 'matte');
  const tiers = [[0.95, 1.6, 1.5, 'trunk_1'], [1.85, 1.5, 1.25, 'trunk_2'], [2.75, 1.4, 1.02, 'canopy'], [3.6, 1.3, 0.76, 'trunk_3'], [4.4, 1.6, 0.5, 'trunk_4']];
  const ops = [
    bone('root', [0, 0, 0], [0, 0.15, 0]),
    ...chain('trunk', J, 'root'),
    bone('canopy', [0, 2.8, 0], [0, 3.5, 0], 'trunk_2'),
    ...stemParts('trunk', ['trunk_1', 'trunk_2', 'trunk_3', 'trunk_4'], J, R, look('#6b4528', 'wood'), 8),
    cone('trunk_flare', [0, 0, 0], [0, 0.35, 0], 0.34, 0.22, 'trunk_1', look('#5a3a20', 'wood'), { segments: 8 }),
    ...tiers.map(([y0, H, Rt, b], i) => lathe(`tier_${i + 1}`, [0, y0, 0], [0, y0 + 1, 0], [[0, 0.3], [Rt, 0], [Rt * 0.86, 0.13], [0, H]], b, i % 2 ? PINE2 : PINE1, { segments: 9 })),
    ...[[0.9, 1.0, 0.5], [-0.75, 1.92, 0.6], [0.3, 2.8, -0.85]].map(([x, y, z], i) => cone(`pine_cone_${i + 1}`, [x, y + 0.02, z], [x * 1.02, y - 0.13, z * 1.02], 0.045, 0.02, ['trunk_1', 'trunk_2', 'canopy'][i], look('#7a4f2a', 'wood'), { segments: 7 })),
    allow('trunk_*', '*', 'the trunk runs up through the needle tiers'),
    allow('tier_*', '*', 'needle tiers are stacked into one another'),
    { op: 'gesture', kind: 'sway', name: 'idle', wind: [1, 0, 0.3], amount: 0.3 },
  ];
  base({ type: 'pine_tree', aliases: ['pine', 'fir', 'fir_tree', 'spruce', 'evergreen', 'conifer'], height: 6,
    description: 'a tall pine tree (6 m): a straight trunk on bones trunk_1..4 with five stacked dark-green needle tiers riding the trunk (the middle tier on bone canopy) and a few pine cones; clip idle (sways in the wind)',
    next: "make it act: gestures falling_leaves {style:'snow'} (snow drifting off it), falling_leaves {colors:['#7a5a2a','#9c7a3a']} (dry needles), sway {amount:0.8} (a storm), fireflies {at:'canopy.tail', radius:2}, sparkle {at:'trunk_4.tail'} (a star on top). render clip 'idle' to see it.",
    ops,
    gestures: [
      { op: 'gesture', kind: 'falling_leaves', style: 'snow', name: 'snowfall' },
      { op: 'gesture', kind: 'falling_leaves', colors: ['#7a5a2a', '#9c7a3a'], name: 'needles' },
      { op: 'gesture', kind: 'sway', amount: 0.8, name: 'storm' },
      { op: 'gesture', kind: 'fireflies', at: 'canopy.tail', radius: 2, name: 'fireflies' },
      { op: 'gesture', kind: 'sparkle', at: 'trunk_4.tail', name: 'star' },
    ] });
}

// =====================================================================================================
// BUSH (0.8 m): a round leafy shrub: seven clumps on leaf bones (leaf_1..6 flutter) and a top clump on bone foliage, on a
// two-bone stem; red berries; clip idle (rustles in the wind)
{
  const clumps = [
    [[0, 0.52, 0], 0.28, 'foliage', LEAF1], [[0.3, 0.34, 0.08], 0.25, 'leaf_1', LEAF2], [[-0.3, 0.35, 0.02], 0.26, 'leaf_2', LEAF3],
    [[0.04, 0.32, 0.3], 0.24, 'leaf_3', LEAF1], [[-0.05, 0.36, -0.28], 0.25, 'leaf_4', LEAF2], [[0.27, 0.21, -0.24], 0.2, 'leaf_5', LEAF3],
    [[-0.26, 0.21, 0.26], 0.2, 'leaf_6', LEAF2],
  ];
  const rnd = rng(11), berries = [];
  clumps.forEach(([c, r, b], i) => {
    for (let k = 0; k < 2; k++) {
      const a = rnd() * 2 * Math.PI, e = (0.05 + rnd() * 0.6);
      let d = [Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e)];
      const out = norm([c[0], 0, c[2]]); if (i) d = norm(add(d, mul(out, 1.2)));
      berries.push(ball(`berry_${i + 1}_${k + 1}`, add(c, mul(d, r - 0.006)), 0.03, b, look('#d0283a', 'gloss'), { segments: 8 }));
    }
  });
  const ops = [
    bone('root', [0, 0, 0], [0, 0.08, 0]),
    bone('stem_1', [0, 0, 0], [0, 0.25, 0], 'root'),
    bone('stem_2', [0, 0.25, 0], [0, 0.45, 0], 'stem_1'),
    bone('foliage', [0, 0.45, 0], [0, 0.52, 0], 'stem_2'),
    ...clumps.slice(1).map(([c, , b], i) => bone(b, i < 4 ? [0, 0.3, 0] : [0, 0.12, 0], c, i < 4 ? 'stem_2' : 'stem_1')),
    cyl('twig_1', [0, 0, 0], [0, 0.26, 0], 0.035, 'stem_1', BARKD, { segments: 7 }),
    cyl('twig_2', [0, 0.25, 0], [0, 0.46, 0], 0.03, 'stem_2', BARKD, { segments: 7 }),
    ...[[0.14, 0.13, 0.1], [-0.13, 0.12, -0.12], [0.05, 0.12, -0.16]].map((t, i) => cyl(`twig_${i + 3}`, [0, 0.02, 0], t, 0.022, 'stem_1', BARKD, { segments: 6 })),
    ...clumps.map(([c, r, b, lk], i) => ball(`clump_${i + 1}`, c, r, b, lk, { segments: 9 })),
    ...berries,
    allow('clump_*', '*', 'leafy clumps grow into one another'),
    allow('berry_*', '*', 'berries sit in the leaves'),
    allow('twig_*', '*', 'twigs run up into the leaves'),
    { op: 'gesture', kind: 'sway', name: 'idle', wind: [1, 0, 0.3], amount: 0.6 },
  ];
  base({ type: 'bush', aliases: ['shrub', 'berry_bush', 'shrubbery'], height: 0.8,
    description: 'a round leafy bush (0.8 m tall, 1.1 m across) with red berries: seven leaf clumps, six on bones leaf_1..leaf_6 (they flutter) and the top one on bone foliage, on a two-bone stem (stem_1, stem_2) with twigs; clip idle (the bush rustles in the wind)',
    next: "make it act: gestures falling_leaves (leaves drop off it), fireflies {at:'foliage.tail', radius:0.8}, sway {amount:1.5} (a gust shakes it, something hiding inside), poof, sparkle {at:'foliage.tail'}. Recolour: edit_solid {name:'clump_1', set:{color}} (clump_1..7), berries berry_*. render clip 'idle' to see it.",
    ops,
    gestures: [
      { op: 'gesture', kind: 'falling_leaves', name: 'leaves' },
      { op: 'gesture', kind: 'fireflies', at: 'foliage.tail', radius: 0.8, name: 'fireflies' },
      { op: 'gesture', kind: 'sway', amount: 1.5, name: 'rustle' },
      { op: 'gesture', kind: 'poof', name: 'poof' },
      { op: 'gesture', kind: 'sparkle', at: 'foliage.tail', name: 'sparkle' },
    ] });
}

// =====================================================================================================
// ROCK (0.6 m): a lumpy grey boulder (hulls) with a mossy cap and a pebble on bone rock, three grass tufts at its foot on
// bones stalk_1..3; clip idle (the grass sways in the breeze)
{
  const lumpPts = (c, rad, n, seed) => {
    const rnd = rng(seed), out = [];
    for (let i = 0; i < n; i++) {
      const y = 1 - (2 * (i + 0.5)) / n, r = Math.sqrt(1 - y * y), ph = i * 2.39996;
      const j = 0.84 + rnd() * 0.26;
      out.push([c[0] + rad[0] * r * Math.cos(ph) * j, Math.max(0, c[1] + rad[1] * y * j), c[2] + rad[2] * r * Math.sin(ph) * j]);
    }
    return out;
  };
  const main = lumpPts([0, 0.28, 0], [0.48, 0.3, 0.4], 22, 3), lump = lumpPts([0.36, 0.17, 0.2], [0.27, 0.18, 0.24], 14, 5);
  const mossPts = main.map((p) => add([0, 0.28, 0], mul(sub(p, [0, 0.28, 0]), 1.04)));
  const GRASS = look('#5f9e38', 'matte'), GRASS2 = look('#79b347', 'matte');
  const tufts = [[-0.62, 0.22], [0.42, 0.45], [-0.1, -0.52]];
  const ops = [
    bone('rock', [0, 0, 0], [0, 0.6, 0]),
    ...tufts.map(([x, z], i) => bone(`stalk_${i + 1}`, [x, 0, z], [x, 0.14, z], 'rock')),
    hull('rock_main', main, 'rock', STONE),
    hull('rock_lump', lump, 'rock', STONE2),
    hull('rock_pebble', [[-0.7, 0, 0.05], [-0.58, 0, 0.1], [-0.62, 0, -0.04], [-0.65, 0.07, 0.04], [-0.6, 0.05, 0.06]], 'rock', STONE2, { radius: 0.02, segments: 6 }),
    hull('moss', mossPts, 'rock', look('#5d8a33', 'matte')),
    ball('moss_cap', [-0.1, 0.8, -0.08], 0.42, 'rock', {}, { segments: 12 }),
    { op: 'boolean', target: 'moss', tool: 'moss_cap', mode: 'intersect' },
    ...tufts.flatMap(([x, z], i) => [0, 1, 2, 3, 4].map((k) => {
      const a = (k / 5) * 2 * Math.PI + i, dx = Math.cos(a), dz = Math.sin(a), h = 0.1 + ((k * 37 + i * 11) % 5) * 0.012;
      return cone(`blade_${i + 1}_${k + 1}`, [x + dx * 0.015, 0, z + dz * 0.015], [x + dx * 0.06, h, z + dz * 0.06], 0.011, 0.001, `stalk_${i + 1}`, k % 2 ? GRASS : GRASS2, { segments: 5 });
    })),
    ball('daisy', [0.42 + 0.03, 0.13, 0.45], 0.018, 'stalk_2', look('#ffffff', 'matte'), { segments: 8 }),
    ball('daisy_eye', [0.42 + 0.03, 0.143, 0.45], 0.009, 'stalk_2', look('#f5c518', 'matte'), { segments: 6 }),
    allow('blade_*', 'rock_*', 'grass grows against the rock'),
    { op: 'gesture', kind: 'sway', name: 'idle', wind: [1, 0, 0.4], amount: 1.4 },
  ];
  base({ type: 'rock', aliases: ['boulder', 'stone', 'big_rock'], height: 0.6,
    description: 'a lumpy grey boulder (0.6 m tall, 1.2 m across) with a mossy cap and a pebble, all on bone rock; three grass tufts at its foot on bones stalk_1..stalk_3 (one with a daisy); clip idle (the grass sways in the breeze; the rock itself is still)',
    next: "make it act: gestures sparkle {at:'rock.tail'} (a magic stone), poof (it vanishes), fireflies {at:'rock.tail', radius:0.6}, poof {color:'#c8b89a'} (a cloud of dust), dust_motes {beam:true}, smoke {from:'rock.tail', color:'#d8d8d8'} (a hot rock steams). Recolour: edit_solid {name:'rock_main', set:{color}} (rock_lump, rock_pebble, moss). render clip 'idle' to see it.",
    ops,
    gestures: [
      { op: 'gesture', kind: 'sparkle', at: 'rock.tail', name: 'sparkle' },
      { op: 'gesture', kind: 'poof', name: 'poof' },
      { op: 'gesture', kind: 'fireflies', at: 'rock.tail', radius: 0.6, name: 'fireflies' },
      { op: 'gesture', kind: 'dust_motes', beam: true, name: 'motes' },
      { op: 'gesture', kind: 'smoke', from: 'rock.tail', color: '#d8d8d8', name: 'steam' },
      { op: 'gesture', kind: 'poof', color: '#c8b89a', name: 'dust' },
    ] });
}

// =====================================================================================================
// FLOWER (0.4 m): a pink flower in a clay pot: a 3-bone stem (stem_1..3), two leaves (leaf.L/leaf.R), six petals on
// petal_1..6 (modelled open) round a yellow centre on bone stamen; clip idle (sways, the petals flutter)
{
  const n = 6, petals = [], FC = [0, 0.345, 0];
  for (let i = 0; i < n; i++) {
    const th = (i / n) * 2 * Math.PI + 0.3, e = 0.5, d = [Math.cos(th) * Math.cos(e), Math.sin(e), Math.sin(th) * Math.cos(e)];
    const h = add(FC, mul(d, 0.01)), t = add(h, mul(d, 0.075));
    petals.push(bone(`petal_${i + 1}`, h, t, 'flower'), blade(`petal_${i + 1}`, h, t, 0.03, 0.0035, [-Math.sin(th), 0, Math.cos(th)], `petal_${i + 1}`, look(i % 2 ? '#f27aa9' : '#f590b8', 'matte')));
  }
  const SJ = [[0, 0.1, 0], [0, 0.18, 0], [0, 0.26, 0], [0, 0.33, 0]];
  const STEM = look('#4c8a32', 'matte'), LEAFG = look('#5aa83c', 'matte');
  const ops = [
    bone('pot', [0, 0, 0], [0, 0.1, 0]),
    ...chain('stem', SJ, 'pot'),
    bone('flower', [0, 0.33, 0], [0, 0.355, 0], 'stem_3'),
    bone('stamen', [0, 0.342, 0], [0, 0.368, 0], 'flower'),
    bone('leaf.L', [0.004, 0.16, 0], [0.1, 0.19, 0.015], 'stem_1'),
    bone('leaf.R', [-0.004, 0.17, 0], [-0.095, 0.205, -0.02], 'stem_1'),
    lathe('pot_body', [0, 0, 0], [0, 1, 0], [[0, 0], [0.045, 0], [0.058, 0.085], [0.054, 0.085], [0.048, 0.09], [0, 0.09]], 'pot', look('#c0643c', 'ceramic'), { segments: 16 }),
    lathe('pot_rim', [0, 0, 0], [0, 1, 0], [[0.05, 0.082], [0.066, 0.082], [0.068, 0.112], [0.056, 0.112], [0.05, 0.1]], 'pot', look('#a9532f', 'ceramic'), { segments: 16 }),
    cyl('soil', [0, 0.085, 0], [0, 0.104, 0], 0.054, 'pot', look('#4a3222', 'matte'), { segments: 16 }),
    ...stemParts('stem', ['stem_1', 'stem_2', 'stem_3'], SJ, [0.006, 0.006, 0.0055, 0.005], STEM, 8),
    blade('leaf_L', [0.004, 0.16, 0], [0.1, 0.19, 0.015], 0.028, 0.0035, [0, 0.55, 1], 'leaf.L', LEAFG),
    blade('leaf_R', [-0.004, 0.17, 0], [-0.095, 0.205, -0.02], 0.027, 0.0035, [0, -0.55, 1], 'leaf.R', LEAFG),
    ball('calyx', [0, 0.338, 0], 0.014, 'flower', STEM, { segments: 8 }),
    ball('stamen', [0, 0.352, 0], 0.019, 'stamen', look('#f5c518', 'matte'), { segments: 10 }),
    ...petals,
    allow('petal_*', '*', 'petals meet at the flower centre'),
    allow('leaf_*', 'stem_*', 'leaves grow out of the stem'),
    allow('stem_*', '*', 'the stem runs into the soil and the flower head'),
    { op: 'gesture', kind: 'sway', name: 'idle', wind: [1, 0, 0.3] },
  ];
  base({ type: 'flower', aliases: ['potted_flower', 'flowerpot', 'pot_flower', 'blossom'], height: 0.4,
    description: 'a pink flower in a terracotta pot (0.4 m): a 3-bone stem (stem_1..3), two leaves on bones leaf.L/leaf.R, six petals on bones petal_1..6 (modelled open) round a yellow centre on bone stamen, the head on bone flower; clip idle (it sways, the petals and leaves flutter)',
    next: "make it act: gestures bloom {mode:'cycle'} (opens and closes), wilt {mode:'cycle'} (droops and perks up), falling_leaves {style:'petals', from:'flower.tail', radius:0.06}, sparkle {at:'flower.tail'}, fireflies {at:'flower.tail', radius:0.25} (bees). Recolour petals: edit_solid {name:'petal_1', set:{color}} (petal_1..6). render clip 'idle' to see it.",
    ops,
    gestures: [
      { op: 'gesture', kind: 'bloom', mode: 'cycle', name: 'bloom' },
      { op: 'gesture', kind: 'wilt', mode: 'cycle', name: 'wilt' },
      { op: 'gesture', kind: 'falling_leaves', style: 'petals', from: 'flower.tail', radius: 0.06, name: 'petals' },
      { op: 'gesture', kind: 'sparkle', at: 'flower.tail', name: 'sparkle' },
      { op: 'gesture', kind: 'fireflies', at: 'flower.tail', radius: 0.25, name: 'bees' },
    ] });
}

// =====================================================================================================
// SUNFLOWER (1.8 m): a tall stem on stem_1..5 with four big leaves (leaf_1..4), a heavy head facing forward on bone flower
// (brown seed disc, green back with sepals), eighteen yellow petals on petal_1..18; clip idle (sways, petals flutter)
{
  const SJ = [[0, 0, 0], [0, 0.36, 0], [0, 0.72, 0], [0, 1.06, 0.01], [0, 1.34, 0.03], [0, 1.56, 0.07]];
  const C = [0, 1.645, 0.13], N = norm([0, -0.3, 1]), U = [1, 0, 0], Vv = cross(N, U);
  const STEM = look('#4f8a2e', 'matte'), LEAFG = look('#5c9e36', 'matte'), LEAFG2 = look('#4e8f2e', 'matte');
  const petals = [], NP = 18;
  for (let i = 0; i < NP; i++) {
    const a = (i / NP) * 2 * Math.PI, rad = add(mul(U, Math.cos(a)), mul(Vv, Math.sin(a)));
    const d = norm(add(rad, mul(N, 0.22))), h = add(add(C, mul(rad, 0.12)), mul(N, 0.012)), t = add(h, mul(d, 0.135));
    petals.push(bone(`petal_${i + 1}`, h, t, 'flower'), blade(`petal_${i + 1}`, h, t, 0.032, 0.005, cross(N, d), `petal_${i + 1}`, look(i % 2 ? '#f7c21a' : '#f0a818', 'matte')));
  }
  const leaves = [[1, 0.36, 15], [2, 0.7, 195], [3, 1.03, 80], [4, 1.3, 260]].map(([k, y, yaw]) => {
    const dir = [Math.cos(yaw * D2R), 0, Math.sin(yaw * D2R)], h = [dir[0] * 0.03, y, (k > 2 ? 0.02 : 0) + dir[2] * 0.03];
    const t = add(h, [dir[0] * 0.4, 0.1, dir[2] * 0.4]);
    return { k, h, t, across: add(norm(cross(dir, [0, 1, 0])), [0, 0.4, 0]) };
  });
  const ops = [
    bone('root', [0, 0, 0], [0, 0.06, 0]),
    ...chain('stem', SJ, 'root'),
    bone('flower', SJ[5], add(C, mul(N, 0.06)), 'stem_5'),
    ...leaves.map(({ k, h, t }) => bone(`leaf_${k}`, h, t, `stem_${k}`)),
    lathe('soil_mound', [0, 0, 0], [0, 1, 0], [[0, 0], [0.22, 0], [0.14, 0.05], [0, 0.07]], 'root', look('#6b4a2e', 'matte'), { segments: 12 }),
    ...stemParts('stem', ['stem_1', 'stem_2', 'stem_3', 'stem_4', 'stem_5'], SJ, [0.042, 0.038, 0.034, 0.03, 0.027, 0.024], STEM, 8),
    ...leaves.flatMap(({ k, h, t, across }) => [
      blade(`leaf_${k}`, add(h, mul(sub(t, h), 0.15)), t, 0.15, 0.008, across, `leaf_${k}`, k % 2 ? LEAFG : LEAFG2),
      cyl(`petiole_${k}`, h, add(h, mul(sub(t, h), 0.25)), 0.01, `leaf_${k}`, STEM, { segments: 6 }),
    ]),
    cyl('neck', SJ[5], add(C, mul(N, -0.05)), 0.025, 'flower', STEM, { segments: 8 }),
    cyl('disc', add(C, mul(N, -0.03)), add(C, mul(N, 0.025)), 0.15, 'flower', look('#6b4220', 'matte'), { segments: 20 }),
    cone('seeds', add(C, mul(N, 0.025)), add(C, mul(N, 0.05)), 0.135, 0.085, 'flower', look('#3d2614', 'matte'), { segments: 20 }),
    cone('head_back', add(C, mul(N, -0.03)), add(C, mul(N, -0.09)), 0.15, 0.05, 'flower', STEM, { segments: 14 }),
    cone('sepal', add(add(C, mul(U, 0.12)), mul(N, -0.045)), add(add(C, mul(U, 0.2)), mul(N, -0.06)), 0.026, 0.002, 'flower', LEAFG, { segments: 5, pattern: { count: 12, axis: P(N), center: P(C) } }),
    ...petals,
    allow('petal_*', '*', 'petals sit round the seed disc'),
    allow('stem_*', '*', 'the stem runs into the head and the leaves'),
    allow('petiole_*', '*', 'leaf stalks grow out of the stem'),
    allow('leaf_*', 'stem_*', 'leaves grow out of the stem'),
    { op: 'gesture', kind: 'sway', name: 'idle', wind: [1, 0, 0.3], amount: 0.8 },
  ];
  base({ type: 'sunflower', aliases: ['sun_flower', 'helianthus'], height: 1.85,
    description: 'a tall sunflower (1.85 m) on a little soil mound: stem on bones stem_1..5, four big leaves on leaf_1..4, a heavy head facing forward (+z) on bone flower (brown seed disc, green back with sepals) with eighteen yellow petals on petal_1..18 (modelled open); clip idle (it sways in the wind, the leaves and petals flutter)',
    next: "make it act: gestures wilt {mode:'cycle'} (the head droops and perks up), bloom {mode:'cycle'} (the petals open and close), falling_leaves {style:'petals', from:'flower.tail', radius:0.25, colors:['#f7c21a','#f0a818']}, fireflies {at:'flower.tail', radius:0.4} (bees), sparkle {at:'flower.tail'}. render clip 'idle' to see it.",
    ops,
    gestures: [
      { op: 'gesture', kind: 'wilt', mode: 'cycle', name: 'wilt' },
      { op: 'gesture', kind: 'bloom', mode: 'cycle', name: 'bloom' },
      { op: 'gesture', kind: 'falling_leaves', style: 'petals', from: 'flower.tail', radius: 0.25, colors: ['#f7c21a', '#f0a818'], name: 'petals' },
      { op: 'gesture', kind: 'fireflies', at: 'flower.tail', radius: 0.4, name: 'bees' },
      { op: 'gesture', kind: 'sparkle', at: 'flower.tail', name: 'sparkle' },
    ] });
}

// =====================================================================================================
// CACTUS (2.5 m): a ribbed saguaro column on trunk_1..3 with two arms (arm_L1/L2, arm_R1/R2), rows of spines, a pink
// flower on top (bone flower) and a bud on the right arm (bone flower_2), on a sand mound; clip idle (a gentle sway)
{
  const CG = look('#4f8f3a', 'matte'), RIB = look('#5ea446', 'matte'), SPINE = look('#f3ead2', 'matte'), PINK = look('#ff6b8f', 'matte'), PINK2 = look('#ff8aa6', 'matte');
  const J = [[0, 0, 0], [0, 0.9, 0], [0, 1.75, 0], [0, 2.2, 0]];
  const flowerOps = (nm, c, sz, b) => {
    const out = [];
    for (let i = 0; i < 5; i++) {
      const th = (i / 5) * 2 * Math.PI, e = 0.6, d = [Math.cos(th) * Math.cos(e), Math.sin(e), Math.sin(th) * Math.cos(e)];
      const h = add(c, mul(d, sz * 0.2));
      out.push(blade(`${nm}_petal_${i + 1}`, h, add(h, mul(d, sz)), sz * 0.4, sz * 0.09, [-Math.sin(th), 0, Math.cos(th)], b, i % 2 ? PINK : PINK2));
    }
    out.push(ball(`${nm}_heart`, add(c, [0, sz * 0.15, 0]), sz * 0.32, b, look('#f5c518', 'matte'), { segments: 8 }));
    return out;
  };
  const arm = (s, n, y0, x1, y1, x2, y2) => {
    const A = [s * 0.12, y0, 0], E = [x1, y1, 0], T = [x2, y2, 0];
    return { bones: [bone(`arm_${n}1`, A, E, y0 < 1.2 ? 'trunk_2' : 'trunk_2'), bone(`arm_${n}2`, E, T, `arm_${n}1`)],
      parts: [
        cyl(`arm_${n}_out`, A, E, 0.17, `arm_${n}1`, CG, { segments: 10 }),
        ball(`arm_${n}_elbow`, E, 0.17, `arm_${n}2`, CG, { segments: 10 }),
        cone(`arm_${n}_up`, E, T, 0.17, 0.16, `arm_${n}2`, CG, { segments: 10 }),
        ball(`arm_${n}_tip`, T, 0.16, `arm_${n}2`, CG, { segments: 10 }),
        cyl(`rib_arm_${n}`, [x1 + 0.155, y1, 0], [x2 + 0.148, y2, 0], 0.03, `arm_${n}2`, RIB, { segments: 6, pattern: { count: 10, axis: 'y', center: [x1, 0, 0] } }),
        cone(`spine_arm_${n}`, [x1 + 0.175, (y1 + y2) / 2, 0], [x1 + 0.22, (y1 + y2) / 2, 0], 0.011, 0.001, `arm_${n}2`, SPINE, { segments: 5, pattern: { count: 10, axis: 'y', center: [x1, 0, 0] } }),
      ] };
  };
  const L = arm(-1, 'L', 0.95, -0.62, 0.98, -0.64, 1.62), Rr = arm(1, 'R', 1.35, 0.58, 1.4, 0.6, 1.95);
  const ops = [
    bone('root', [0, 0, 0], [0, 0.1, 0]),
    ...chain('trunk', J, 'root'),
    ...L.bones, ...Rr.bones,
    bone('flower', [0, 2.42, 0], [0, 2.52, 0], 'trunk_3'),
    bone('flower_2', [0.6, 2.08, 0], [0.6, 2.16, 0], 'arm_R2'),
    lathe('sand', [0, 0, 0], [0, 1, 0], [[0, 0], [0.6, 0], [0.42, 0.05], [0, 0.08]], 'root', look('#dcc38c', 'matte'), { segments: 12 }),
    ...[[0.5, 0.03, 0.25, 0.05], [-0.38, 0.03, -0.42, 0.04]].map(([x, y, z, r], i) => ball(`pebble_${i + 1}`, [x, y, z], r, 'root', STONE2, { segments: 6 })),
    cyl('trunk_1', J[0], J[1], 0.27, 'trunk_1', CG, { segments: 12 }),
    ball('trunk_joint_1', J[1], 0.27, 'trunk_2', CG, { segments: 12 }),
    cyl('trunk_2', J[1], J[2], 0.27, 'trunk_2', CG, { segments: 12 }),
    ball('trunk_joint_2', J[2], 0.27, 'trunk_3', CG, { segments: 12 }),
    cone('trunk_3', J[2], J[3], 0.27, 0.25, 'trunk_3', CG, { segments: 12 }),
    ball('trunk_top', J[3], 0.25, 'trunk_3', CG, { segments: 12 }),
    ...[[0, 1], [1, 2], [2, 3]].map(([a, b]) => cone(`rib_trunk_${b}`, [0.255, J[a][1], 0], [b === 3 ? 0.235 : 0.255, J[b][1], 0], 0.045, b === 3 ? 0.04 : 0.045, `trunk_${b}`, RIB, { segments: 6, pattern: { count: 12, axis: 'y', center: [0, 0, 0] } })),
    ...[[0.3, 1], [0.65, 1], [1.15, 2], [1.5, 2], [1.95, 3]].map(([y, b], i) => cone(`spine_row_${i + 1}`, [0.29, y, 0], [0.345, y, 0], 0.012, 0.001, `trunk_${b}`, SPINE, { segments: 5, pattern: { count: 12, axis: 'y', center: [0, y, 0] } })),
    ...L.parts, ...Rr.parts,
    ...flowerOps('flower', [0, 2.43, 0], 0.13, 'flower'),
    ...flowerOps('bud', [0.6, 2.09, 0], 0.09, 'flower_2'),
    allow('trunk_*', '*', 'column segments, ribs and spines are one cactus'),
    allow('arm_*', '*', 'the arms grow out of the column'),
    allow('rib_*', '*', 'ribs run along the column and arms'),
    allow('spine_*', '*', 'spines sit on the ribs'),
    allow('flower_*', '*', 'the flower sits on the top'),
    allow('bud_*', '*', 'the bud sits on the arm tip'),
    { op: 'gesture', kind: 'sway', name: 'idle', wind: [1, 0, 0.2], amount: 0.25 },
  ];
  base({ type: 'cactus', aliases: ['saguaro', 'saguaro_cactus', 'desert_cactus'], height: 2.5,
    description: 'a saguaro cactus (2.5 m) on a sand mound: a ribbed green column on bones trunk_1..3 with rows of pale spines, two arms that bend up (bones arm_L1/arm_L2, arm_R1/arm_R2), a pink flower on top (bone flower) and a pink bud on the right arm (bone flower_2); clip idle (a gentle sway in the hot wind)',
    next: "make it act: gestures sparkle {at:'flower.tail'}, fireflies {at:'flower.tail', radius:0.6} (bees), wilt {mode:'cycle'} (it droops in the heat), dust_motes {beam:true}, poof. render clip 'idle' to see it.",
    ops,
    gestures: [
      { op: 'gesture', kind: 'sparkle', at: 'flower.tail', name: 'sparkle' },
      { op: 'gesture', kind: 'fireflies', at: 'flower.tail', radius: 0.6, name: 'bees' },
      { op: 'gesture', kind: 'wilt', mode: 'cycle', name: 'wilt' },
      { op: 'gesture', kind: 'dust_motes', beam: true, name: 'motes' },
      { op: 'gesture', kind: 'poof', name: 'poof' },
    ] });
}

// =====================================================================================================
// WELL (2.2 m): a round stone well (hollow ring of blocks, water inside), two posts and a shingled gable roof, a winch
// (bone winch, hinge x) with a drum and crank, a rope (bone rope, scales) and a bucket (bone bucket, slide y); clip draw
{
  const RIM = 0.88, WY = 0.4, BZ = 0.1, B0 = 0.93, DRUM = 1.45, TRAVEL = 0.6, ROPE0 = DRUM - (B0 + 0.34);
  const th = Math.atan2(0.46, 0.8), thd = th / D2R, Ls = 1.02, Rg = [0, 2.15, 0];
  const roofSlab = (nm, sz) => {
    const dir = [0, -Math.sin(th), sz * Math.cos(th)], nrm = [0, Math.cos(th), sz * Math.sin(th)];
    return box(nm, add(add(Rg, mul(dir, Ls / 2)), mul(nrm, 0.03)), [1.95, 0.06, Ls], 'well', look('#a8452f', 'wood'), { rotation: [sz * thd, 0, 0] });
  };
  const ROPE = look('#c9a46a', 'cloth');
  const ops = [
    bone('well', [0, 0, 0], [0, RIM, 0]),
    bone('winch', [-0.62, DRUM, 0], [0.62, DRUM, 0], 'well'),
    hinge('winch', 'x', -100000, 100000),
    bone('rope', [0, DRUM, BZ], [0, B0 + 0.34, BZ], 'well'),
    bone('bucket', [0, B0, BZ], [0, B0 + 0.34, BZ], 'well'),
    { op: 'set_joint', bone: 'bucket', type: 'slide', axis: 'y', min: -0.65, max: 0 },
    lathe('ring', [0, 0, 0], [0, 1, 0], [[0.58, 0], [0.76, 0], [0.76, 0.8], [0.58, 0.8]], 'well', STONE, { segments: 20 }),
    ...[0.1, 0.3, 0.5, 0.7].map((y, i) => { const a = (i % 2 ? 15 : 0) * D2R; return box(`stones_${i + 1}`, [Math.cos(a) * 0.765, y, -Math.sin(a) * 0.765], [0.07, 0.175, 0.3], 'well', i % 2 ? STONE2 : STONE, { chamfer: 0.02, rotation: [0, i % 2 ? 15 : 0, 0], pattern: { count: 12, axis: 'y', center: [0, y, 0] } }); }),
    lathe('rim', [0, 0, 0], [0, 1, 0], [[0.55, 0.8], [0.83, 0.8], [0.83, RIM], [0.55, RIM]], 'well', STONEL, { segments: 20 }),
    cyl('water', [0, 0.2, 0], [0, WY, 0], 0.585, 'well', WATER, { segments: 20 }),
    ...[-1, 1].map((s) => box(`post_${s > 0 ? 'R' : 'L'}`, [s * 0.68, 1.125, 0], [0.12, 1.25, 0.12], 'well', WOOD, { chamfer: 0.01 })),
    box('crossbeam', [0, 1.8, 0], [1.5, 0.1, 0.12], 'well', DARKWOOD, { chamfer: 0.01 }),
    ...[-1, 1].map((s) => slab(`gable_${s > 0 ? 'R' : 'L'}`, [s * 0.68, 1.75, 0], [[-0.78, 0], [0.78, 0], [0, 0.44]], 0.05, 'well', DARKWOOD, { rotation: [0, 90, 0] })),
    roofSlab('roof_front', 1), roofSlab('roof_back', -1),
    cyl('ridge', [-1.0, 2.19, 0], [1.0, 2.19, 0], 0.045, 'well', DARKWOOD, { segments: 8 }),
    cyl('axle', [-0.76, DRUM, 0], [0.8, DRUM, 0], 0.035, 'winch', IRON, { segments: 10 }),
    cyl('drum', [-0.25, DRUM, 0], [0.25, DRUM, 0], 0.1, 'winch', LIGHTWOOD, { segments: 12 }),
    ...[-0.15, -0.05, 0.05, 0.15].map((x, i) => torus(`rope_coil_${i + 1}`, [x, DRUM, 0], 'x', 0.1, 0.016, 'winch', ROPE, { segments: 12 })),
    box('crank_arm', [0.83, DRUM - 0.1, 0], [0.05, 0.26, 0.06], 'winch', IRON, { chamfer: 0.01 }),
    cyl('crank_handle', [0.83, DRUM - 0.2, 0], [0.98, DRUM - 0.2, 0], 0.025, 'winch', DARKWOOD, { segments: 8 }),
    cyl('rope_line', [0, DRUM, BZ], [0, B0 + 0.34, BZ], 0.014, 'rope', ROPE, { segments: 6 }),
    lathe('bucket_body', [0, B0, BZ], [0, B0 + 1, BZ], [[0, 0], [0.11, 0], [0.13, 0.24], [0.115, 0.24], [0.098, 0.02], [0, 0.02]], 'bucket', WOOD, { segments: 14 }),
    ...[0.04, 0.19].map((y, i) => cyl(`bucket_band_${i + 1}`, [0, B0 + y, BZ], [0, B0 + y + 0.022, BZ], 0.115 + y * 0.083 + 0.006, 'bucket', IRON, { segments: 14 })),
    cyl('bucket_water', [0, B0 + 0.02, BZ], [0, B0 + 0.19, BZ], 0.1, 'bucket', WATER, { segments: 14 }),
    ...halfRing('bail', [0, B0 + 0.22, BZ], 'z', 0.12, 0.009, [0, 1, 0], 'bucket', IRON),
    allow('bucket_*', 'water', 'the bucket dips into the water'),
    allow('axle', 'post_*', 'the axle runs through the posts'),
    { op: 'add_clip', name: 'draw', duration: 7, interp: 'smooth',
      keys: { winch: [[0, 0], [0.3, 0], [2.7, TRAVEL / 0.1 / D2R], [3.5, TRAVEL / 0.1 / D2R], [6.3, 0], [7, 0]], bucket: [[0, 0], [0.3, 0], [2.7, -TRAVEL], [3.5, -TRAVEL], [6.3, 0], [7, 0]] },
      scales: { rope: [[0, 1], [0.3, 1], [2.7, [1, (ROPE0 + TRAVEL) / ROPE0, 1]], [3.5, [1, (ROPE0 + TRAVEL) / ROPE0, 1]], [6.3, 1], [7, 1]] } },
    { op: 'gesture', kind: 'splash', into: 'draw', at: [0, WY, BZ], when: 2.6, drops: 10 },
  ];
  base({ type: 'well', aliases: ['wishing_well', 'water_well', 'stone_well'], height: 2.2,
    description: 'a round stone well (2.2 m to the ridge, 1.65 m across): a hollow ring of stone blocks with water inside (surface y 0.4), two wooden posts and a red shingled gable roof, a winch with a rope drum and crank on bone winch (hinge x), the rope on bone rope (scales in y as it pays out) and a wooden bucket on bone bucket (slide y, 0 to -0.65); clip draw (the crank turns, the bucket goes down, splashes into the water and is wound back up)',
    next: "make it act: gestures sparkle {at:[0,0.45,0]} (a wishing well), drip {from:'bucket.head'} (the full bucket drips), splash {at:[0,0.4,0]}, fireflies {at:[0,1.2,0], radius:1}, smoke {from:[0,0.5,0], color:'#c8f0ff'} (mist rising out of it). render clip 'draw' to see it.",
    ops,
    gestures: [
      { op: 'gesture', kind: 'sparkle', at: [0, 0.45, 0], name: 'wish' },
      { op: 'gesture', kind: 'drip', from: 'bucket.head', name: 'drip' },
      { op: 'gesture', kind: 'splash', at: [0, WY, 0], name: 'splash' },
      { op: 'gesture', kind: 'fireflies', at: [0, 1.2, 0], radius: 1, name: 'fireflies' },
      { op: 'gesture', kind: 'smoke', from: [0, 0.5, 0], color: '#c8f0ff', name: 'mist' },
    ] });
}

// =====================================================================================================
// WINDMILL (8 m): a tapered octagonal cream tower with a door and windows, a turning cap (bone cap, hinge y) and four
// lattice sails on a hub (bone sails, hinge z); clip turn (the sails go round)
{
  const HUB = [0, 5.6, 1.7], SL = 3.3, CREAM = look('#efe6d2', 'paint'), CAP = look('#8a3b2a', 'wood');
  const CLOTH = look('#f3ecd8', 'cloth'), FRAME = look('#9a6a3a', 'wood');
  const rot = ([x, y], a) => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)];
  const at = (lx, ly, a, dz = 0) => { const [x, y] = rot([lx, ly], a); return [HUB[0] + x, HUB[1] + y, HUB[2] + dz]; };
  const sails = [];
  [45, 135, 225, 315].forEach((deg, i) => {
    const a = deg * D2R, k = i + 1;
    sails.push(box(`sail_spar_${k}`, at(0, SL / 2 + 0.1, a), [0.14, SL, 0.12], 'sails', DARKWOOD, { rotation: [0, 0, deg] }));
    sails.push(box(`sail_cloth_${k}`, at(0.43, 1.95, a, -0.01), [0.66, 2.5, 0.03], 'sails', CLOTH, { rotation: [0, 0, deg] }));
    sails.push(box(`sail_rail_${k}`, at(0.8, 1.95, a, 0.03), [0.06, 2.6, 0.06], 'sails', FRAME, { rotation: [0, 0, deg] }));
    for (let j = 0; j < 6; j++) sails.push(box(`sail_bar_${k}_${j + 1}`, at(0.42, 0.75 + j * 0.48, a, 0.035), [0.8, 0.05, 0.05], 'sails', FRAME, { rotation: [0, 0, deg] }));
  });
  const ops = [
    bone('tower', [0, 0, 0], [0, 5.3, 0]),
    bone('cap', [0, 5.3, 0], [0, 6.5, 0], 'tower'),
    hinge('cap', 'y', -180, 180),
    bone('sails', HUB, add(HUB, [0, 0, 0.45]), 'cap'),
    hinge('sails', 'z', -100000, 100000),
    cyl('plinth', [0, 0, 0], [0, 0.35, 0], 1.62, 'tower', STONE, { segments: 8 }),
    lathe('tower_body', [0, 0, 0], [0, 1, 0], [[0, 0.3], [1.5, 0.3], [0.98, 5.35], [0, 5.35]], 'tower', CREAM, { segments: 8 }),
    ...[1.8, 3.6].map((y, i) => { const r = 1.5 - (0.52 * (y - 0.3)) / 5.05; return cone(`band_${i + 1}`, [0, y, 0], [0, y + 0.12, 0], r + 0.03, r + 0.02, 'tower', look('#b9a98a', 'paint'), { segments: 8 }); }),
    box('door', [0, 0.95, 1.36], [0.75, 1.3, 0.16], 'tower', DARKWOOD, { chamfer: 0.02 }),
    box('door_frame', [0, 1.0, 1.33], [0.92, 1.45, 0.12], 'tower', look('#c8b892', 'paint')),
    ...[[0, 2.75, 0], [0, 4.3, 0], [90, 3.3, 1], [-90, 3.3, 1], [180, 4.0, 2]].flatMap(([yaw, y, kk], i) => {
      const r = (1.5 - (0.52 * (y - 0.3)) / 5.05) * 0.94, c = [Math.sin(yaw * D2R) * r, y, Math.cos(yaw * D2R) * r];
      return [box(`window_${i + 1}`, c, [0.5, 0.62, 0.14], 'tower', look('#c8b892', 'paint'), { rotation: [0, yaw, 0] }),
        box(`window_glass_${i + 1}`, add(c, [Math.sin(yaw * D2R) * 0.03, 0, Math.cos(yaw * D2R) * 0.03]), [0.36, 0.48, 0.12], 'tower', look('#2e3a48', 'gloss', { emissive: '#ffcf7a', glow: 0.25 }), { rotation: [0, yaw, 0] })];
    }),
    lathe('cap_roof', [0, 5.25, 0], [0, 6.25, 0], [[0, 0], [1.2, 0], [1.16, 0.22], [0.82, 0.72], [0.3, 1.1], [0, 1.2]], 'cap', CAP, { segments: 10 }),
    ball('cap_knob', [0, 6.48, 0], 0.13, 'cap', GOLD, { segments: 10 }),
    cyl('windshaft', [0, HUB[1], 0.5], add(HUB, [0, 0, 0.15]), 0.15, 'sails', DARKWOOD, { segments: 10 }),
    cyl('hub', add(HUB, [0, 0, -0.12]), add(HUB, [0, 0, 0.18]), 0.32, 'sails', WOOD, { segments: 10 }),
    cone('hub_cap', add(HUB, [0, 0, 0.18]), add(HUB, [0, 0, 0.34]), 0.2, 0.06, 'sails', IRON, { segments: 10 }),
    ...sails,
    allow('windshaft', 'cap_roof', 'the windshaft runs out through the cap'),
    allow('door*', 'tower_body', 'the door is set into the tower'),
    { op: 'add_clip', name: 'turn', duration: 6, keys: { sails: [[0, 0], [1.5, -90], [3, -180], [4.5, -270], [6, -360]] } },
  ];
  base({ type: 'windmill', aliases: ['wind_mill', 'grain_mill', 'tower_mill'], height: 8,
    description: 'a country windmill (8 m to the top sail): a tapered octagonal cream tower on a stone plinth with a door, windows and trim bands, a red-brown domed cap on bone cap (hinge y, turns it into the wind), four lattice sails with cloth on a hub on bone sails (hinge z, at the front +z); clip turn (the sails go round once every 6 s, loops)',
    next: "make it act: gestures spin {bone:'sails', axis:'z', period:2, reverse:true} (a strong wind), rotor_spin {rotors:['sails'], mode:'spinup'}, fireflies {at:'tower.mid', radius:3}, falling_leaves {from:[0,7,0], style:'snow', radius:3}, flag {pole:'cap'}. render clip 'turn' to see it.",
    ops,
    gestures: [
      { op: 'gesture', kind: 'spin', bone: 'sails', axis: 'z', period: 2, reverse: true, name: 'gale' },
      { op: 'gesture', kind: 'rotor_spin', rotors: ['sails'], mode: 'spinup', name: 'spinup' },
      { op: 'gesture', kind: 'fireflies', at: 'tower.mid', radius: 3, name: 'fireflies' },
      { op: 'gesture', kind: 'falling_leaves', from: [0, 7, 0], style: 'snow', radius: 3, name: 'snow' },
      { op: 'gesture', kind: 'flag', pole: 'cap', name: 'flag' },
    ] });
}

// =====================================================================================================
// LIGHTHOUSE (10 m): a red-and-white striped tapered tower on a rock plinth, a door and windows, an iron gallery with a
// railing, a glass lamp room with a turning lamp (bone lamp, hinge y), a red roof; clip idle (the lamp turns, beams sweep)
{
  const RED = look('#d23a2c', 'paint'), WHITE = look('#f4f1ea', 'paint'), DARK = look('#2e3238', 'iron');
  const rAt = (y) => 1.5 - (0.55 * (y - 0.6)) / 6.8;
  const bands = 6, y0 = 0.6, y1 = 7.4, bh = (y1 - y0) / bands;
  const ops = [
    bone('tower', [0, 0, 0], [0, 7.6, 0]),
    bone('lamp', [0, 7.95, 0], [0, 8.6, 0], 'tower'),
    hinge('lamp', 'y', -100000, 100000),
    bone('rod', [0, 9.65, 0], [0, 10.05, 0], 'tower'),
    hull('rocks', [...Array.from({ length: 10 }, (_, i) => { const a = i * 0.628; return [Math.cos(a) * (2.0 + (i % 3) * 0.12), 0, Math.sin(a) * (2.0 + (i % 2) * 0.15)]; }),
      ...Array.from({ length: 8 }, (_, i) => { const a = i * 0.785 + 0.3; return [Math.cos(a) * 1.75, 0.55 + (i % 2) * 0.08, Math.sin(a) * 1.75]; })], 'tower', look('#7d7a74', 'stone')),
    ...Array.from({ length: bands }, (_, i) => cone(`stripe_${i + 1}`, [0, y0 + i * bh, 0], [0, y0 + (i + 1) * bh, 0], rAt(y0 + i * bh), rAt(y0 + (i + 1) * bh), 'tower', i % 2 ? WHITE : RED, { segments: 20 })),
    box('door', [0, 1.45, 1.4], [0.7, 1.3, 0.2], 'tower', look('#24506e', 'paint'), { chamfer: 0.02 }),
    box('door_step', [0, 0.66, 1.58], [0.9, 0.12, 0.4], 'tower', STONEL),
    ...[[2.9, 0], [4.4, 180], [5.6, 60]].map(([y, yaw], i) => box(`window_${i + 1}`, [Math.sin(yaw * D2R) * rAt(y) * 0.97, y, Math.cos(yaw * D2R) * rAt(y) * 0.97], [0.36, 0.5, 0.16], 'tower', look('#26303a', 'gloss', { emissive: '#ffd27a', glow: 0.25 }), { rotation: [0, yaw, 0], chamfer: 0.02 })),
    cyl('gallery', [0, 7.4, 0], [0, 7.6, 0], 1.6, 'tower', DARK, { segments: 20 }),
    cone('gallery_corbel', [0, 7.0, 0], [0, 7.4, 0], rAt(7.0), 1.55, 'tower', DARK, { segments: 20 }),
    cyl('rail_post', [1.52, 7.6, 0], [1.52, 8.15, 0], 0.03, 'tower', DARK, { segments: 6, pattern: { count: 16, axis: 'y', center: [0, 7.6, 0] } }),
    torus('rail', [0, 8.15, 0], 'y', 1.52, 0.04, 'tower', DARK, { segments: 24 }),
    torus('rail_mid', [0, 7.88, 0], 'y', 1.52, 0.025, 'tower', DARK, { segments: 24 }),
    cyl('lamp_wall', [0, 7.6, 0], [0, 7.92, 0], 0.88, 'tower', RED, { segments: 16 }),
    cyl('glass', [0, 7.92, 0], [0, 8.9, 0], 0.82, 'tower', look('#d8f0f4', 'gloss', { opacity: 0.3 }), { segments: 16 }),
    cyl('glass_in', [0, 7.9, 0], [0, 8.95, 0], 0.78, 'tower', {}, { segments: 16 }),
    cut('glass', 'glass_in'),
    cyl('mullion', [0.83, 7.92, 0], [0.83, 8.9, 0], 0.035, 'tower', DARK, { segments: 6, pattern: { count: 8, axis: 'y', center: [0, 7.92, 0] } }),
    cyl('pedestal', [0, 7.6, 0], [0, 7.95, 0], 0.16, 'tower', DARK, { segments: 10 }),
    ball('lamp_bulb', [0, 8.3, 0], 0.24, 'lamp', look('#ffe9a0', 'glow', { emissive: '#ffe58a', glow: 1.5 }), { segments: 14 }),
    ...[-1, 1].map((s) => cyl(`lens_${s > 0 ? 'F' : 'B'}`, [0, 8.3, s * 0.2], [0, 8.3, s * 0.34], 0.27, 'lamp', look('#fff4c0', 'glow', { emissive: '#ffe9a0', glow: 1.2 }), { segments: 14 })),
    ...[-1, 1].map((s) => box(`reflector_${s > 0 ? 'R' : 'L'}`, [s * 0.3, 8.3, 0], [0.06, 0.6, 0.5], 'lamp', look('#c8a24a', 'brushed'))),
    cyl('lamp_cage', [0, 7.95, 0], [0, 8.62, 0], 0.03, 'lamp', DARK, { segments: 6 }),
    lathe('roof', [0, 8.88, 0], [0, 9.88, 0], [[0, 0], [1.02, 0], [0.98, 0.08], [0.5, 0.5], [0.14, 0.74], [0, 0.76]], 'tower', look('#b23026', 'paint'), { segments: 16 }),
    ball('finial', [0, 9.7, 0], 0.14, 'tower', DARK, { segments: 10 }),
    cyl('lightning_rod', [0, 9.65, 0], [0, 10.05, 0], 0.025, 'rod', DARK, { segments: 6 }),
    allow('door*', 'stripe_*', 'the door is set into the tower'),
    allow('lamp_cage', 'pedestal', 'the lamp spindle sits in its pedestal'),
    { op: 'gesture', kind: 'spin', bone: 'lamp', axis: 'y', period: 8, name: 'idle' },
    { op: 'gesture', kind: 'blinker', into: 'idle', lights: ['lamp'], pattern: 'beacon', rate: 0.125, color: '#ffe58a', amount: 3 },
  ];
  base({ type: 'lighthouse', aliases: ['light_house', 'beacon_tower', 'lighthouse_tower'], height: 10,
    description: 'a red-and-white striped lighthouse (10 m) on a rock plinth: tapered tower with a blue door and lit windows, an iron gallery with a railing, a glass lamp room with a glowing lamp, lenses and reflectors on bone lamp (hinge y), a red roof with a lightning rod on bone rod; clip idle (the lamp turns every 8 s and two light beams sweep round)',
    next: "make it act: gestures blinker {lights:['lamp'], pattern:'beacon', color:'#ff3020', rate:0.5} (a fast red warning light), blinker {lights:['lamp'], pattern:'blink', rate:0.5, color:'#ffe58a'} (flashing), flag {pole:'rod'}, sparkle {at:'lamp.mid'}, smoke {from:'rod.tail', color:'#e8e8ee'} (sea fog). render clip 'idle' to see it.",
    ops,
    gestures: [
      { op: 'gesture', kind: 'blinker', lights: ['lamp'], pattern: 'beacon', color: '#ff3020', rate: 0.5, name: 'warning' },
      { op: 'gesture', kind: 'blinker', lights: ['lamp'], pattern: 'blink', rate: 0.5, color: '#ffe58a', name: 'flash' },
      { op: 'gesture', kind: 'flag', pole: 'rod', name: 'flag' },
      { op: 'gesture', kind: 'sparkle', at: 'lamp.mid', name: 'sparkle' },
      { op: 'gesture', kind: 'smoke', from: 'rod.tail', color: '#e8e8ee', name: 'fog' },
    ] });
}

// =====================================================================================================
// HOUSE (5 m to the ridge): a storybook cottage: cream walls on a stone footing, steep red roof, a brick chimney on bone
// chimney (smoke), a front door on bone door (hinge y, opens outward), lit windows with shutters, a flower box; clips idle, open
{
  const W = 2.2, Dp = 1.8, WT = 2.7, RIDGE = 4.92, th = Math.atan2(RIDGE - 0.12 - WT, Dp), thd = th / D2R, LS = Math.hypot(Dp, RIDGE - 0.12 - WT) + 0.5;
  const WALL = look('#efe3c8', 'paint'), BEAM = look('#5e3b1a', 'wood'), ROOF = look('#b5523b', 'ceramic'), ROOF2 = look('#9c4330', 'ceramic');
  const BRICK = look('#9c4a36', 'stone'), GLASS = look('#3a4a58', 'gloss', { emissive: '#ffd27a', glow: 0.45 }), SHUT = look('#3f7a5a', 'paint');
  const roofSlab = (nm, sz) => {
    const Rg = [0, RIDGE - 0.12, 0], dir = [0, -Math.sin(th), sz * Math.cos(th)], nrm = [0, Math.cos(th), sz * Math.sin(th)];
    return [box(nm, add(add(Rg, mul(dir, LS / 2 - 0.05)), mul(nrm, 0.08)), [2 * W + 0.6, 0.16, LS], 'house', ROOF, { rotation: [sz * thd, 0, 0] }),
      ...[0.6, 1.2, 1.8, 2.4].map((s, i) => box(`${nm}_row_${i + 1}`, add(add(Rg, mul(dir, s)), mul(nrm, 0.165)), [2 * W + 0.6, 0.03, 0.08], 'house', ROOF2, { rotation: [sz * thd, 0, 0] }))];
  };
  // a window on the front (+z, face='F') or a side (+x, 'R' / -x, 'L'): frame, glowing glass, cross bars, two shutters
  const win = (nm, c, face, w = 0.8, h = 0.9) => {
    const rotY = { F: 0, B: 180, R: 90, L: -90 }[face], n = { F: [0, 0, 1], B: [0, 0, -1], R: [1, 0, 0], L: [-1, 0, 0] }[face], sd = cross([0, 1, 0], n);
    const o = (k) => add(c, mul(n, k));
    return [
      box(`${nm}_frame`, o(0.03), [w + 0.14, h + 0.14, 0.08], 'house', look('#f7f2e6', 'paint'), { rotation: [0, rotY, 0] }),
      box(`${nm}_glass`, o(0.05), [w, h, 0.06], 'house', GLASS, { rotation: [0, rotY, 0] }),
      box(`${nm}_bar_v`, o(0.085), [0.05, h, 0.04], 'house', look('#f7f2e6', 'paint'), { rotation: [0, rotY, 0] }),
      box(`${nm}_bar_h`, o(0.085), [w, 0.05, 0.04], 'house', look('#f7f2e6', 'paint'), { rotation: [0, rotY, 0] }),
      ...[-1, 1].map((s) => box(`${nm}_shutter_${s > 0 ? 'a' : 'b'}`, add(o(0.04), mul(sd, s * (w / 2 + 0.07 + 0.2))), [0.38, h + 0.1, 0.05], 'house', SHUT, { rotation: [0, rotY, 0] })),
    ];
  };
  const DX = -0.95, DW = 0.9, DH = 1.85, DY = 0.3, FZ = Dp;
  const ops = [
    bone('house', [0, 0, 0], [0, WT, 0]),
    bone('door', [DX - DW / 2, DY, FZ + 0.005], [DX - DW / 2, DY + DH, FZ + 0.005], 'house'),
    hinge('door', 'y', -105, 0),
    bone('chimney', [1.35, 4.6, -0.7], [1.35, 5.75, -0.7], 'house'),
    box('footing', [0, 0.15, 0], [2 * W + 0.2, 0.3, 2 * Dp + 0.2], 'house', STONE, { chamfer: 0.03 }),
    box('walls', [0, (DY + WT) / 2, 0], [2 * W, WT - DY, 2 * Dp], 'house', WALL),
    box('door_hole', [DX, DY + DH / 2 + 0.005, FZ], [DW + 0.04, DH + 0.01, 0.4], 'house', {}),
    cut('walls', 'door_hole'),
    box('hall', [DX, DY + DH / 2, FZ - 0.205], [DW + 0.04, DH, 0.01], 'house', look('#2a1d14', 'matte')),
    slab('gables', [0, WT, 0], [[-Dp, 0], [Dp, 0], [0, RIDGE - 0.12 - WT]], 2 * W, 'house', WALL, { rotation: [0, 90, 0] }),
    ...[-1, 1].flatMap((sx) => [-1, 1].map((sz) => box(`corner_${sx > 0 ? 'R' : 'L'}${sz > 0 ? 'F' : 'B'}`, [sx * (W - 0.05), (DY + WT) / 2, sz * (Dp - 0.05)], [0.16, WT - DY, 0.16], 'house', BEAM))),
    box('beam_front', [0, WT - 0.06, Dp + 0.01], [2 * W + 0.04, 0.14, 0.06], 'house', BEAM),
    box('beam_back', [0, WT - 0.06, -Dp - 0.01], [2 * W + 0.04, 0.14, 0.06], 'house', BEAM),
    ...roofSlab('roof_front', 1), ...roofSlab('roof_back', -1),
    cyl('ridge', [-W - 0.32, RIDGE + 0.03, 0], [W + 0.32, RIDGE + 0.03, 0], 0.1, 'house', ROOF2, { segments: 8 }),
    box('door_hood', [DX, DY + DH + 0.18, FZ + 0.15], [DW + 0.4, 0.08, 0.34], 'house', ROOF2, { rotation: [-12, 0, 0] }),
    box('door_step', [DX, 0.07, FZ + 0.32], [DW + 0.3, 0.14, 0.46], 'house', STONEL, { chamfer: 0.02 }),
    box('door_leaf', [DX, DY + DH / 2, FZ - 0.035], [DW, DH, 0.07], 'door', look('#7a3e22', 'wood')),
    ...[-0.25, 0, 0.25].map((x, i) => box(`door_plank_${i + 1}`, [DX + x + 0.125, DY + DH / 2, FZ + 0.0], [0.02, DH - 0.1, 0.012], 'door', look('#5a2c16', 'wood'))),
    box('door_brace', [DX, DY + DH * 0.3, FZ + 0.004], [DW - 0.12, 0.1, 0.02], 'door', look('#5a2c16', 'wood')),
    ball('door_knob', [DX + DW / 2 - 0.12, DY + 0.95, FZ + 0.03], 0.04, 'door', GOLD, { segments: 8 }),
    ...win('win_front', [0.95, 1.55, Dp], 'F'),
    ...win('win_right', [W, 1.55, 0.2], 'R', 0.7),
    ...win('win_left', [-W, 1.55, -0.2], 'L', 0.7),
    ...win('win_back', [0, 1.55, -Dp], 'B'),
    ...win('win_gable', [W, 3.4, 0], 'R', 0.5, 0.55),
    box('flower_box', [0.95, 1.0, Dp + 0.13], [1.0, 0.18, 0.22], 'house', look('#7a4a2a', 'wood')),
    ...[-0.36, -0.12, 0.12, 0.36].map((x, i) => ball(`box_flower_${i + 1}`, [0.95 + x, 1.13, Dp + 0.14], 0.075, 'house', look(i % 2 ? '#e8584a' : '#f2c84a', 'matte'), { segments: 8 })),
    box('chimney_stack', [1.35, 4.7, -0.7], [0.5, 2.0, 0.5], 'chimney', BRICK),
    box('chimney_cap', [1.35, 5.7, -0.7], [0.62, 0.1, 0.62], 'chimney', look('#7a3828', 'stone')),
    box('chimney_pot', [1.35, 5.75, -0.7], [0.2, 0.06, 0.2], 'chimney', look('#2a2320', 'stone')),
    allow('chimney_stack', '*', 'the chimney stack goes down through the roof'),
    allow('door_*', 'walls', 'the door sits in its doorway'),
    { op: 'gesture', kind: 'smoke', name: 'idle', from: 'chimney.tail', duration: 4 },
    { op: 'add_clip', name: 'open', duration: 4, interp: 'smooth', keys: { door: [[0, 0], [0.4, 0], [1.2, -95], [2.8, -95], [3.6, 0], [4, 0]] } },
  ];
  base({ type: 'house', aliases: ['cottage', 'home', 'small_house'], height: 5,
    description: 'a storybook cottage (5 m to the ridge, 4.4 x 3.6 m): cream walls with dark corner beams on a stone footing, a steep red tiled roof, a brick chimney on bone chimney (its tail is the smoke point), a plank front door on bone door (hinge y on its left edge, 0 to -105 opens it outward), warm lit windows with green shutters and a flower box, a door step and hood; clips idle (smoke curls from the chimney) and open (the door swings open and shut)',
    next: "make it act: gestures smoke_ring {from:'chimney.tail'}, hatch {bone:'door', angle:95} (the door opens), falling_leaves {from:[0,7,0], style:'snow', radius:3} (snowing), fireflies {at:[0,1.5,3], radius:2}, blinker {at:{at:'house.tail', offset:[0.95,-1.15,1.9]}, facing:[0,0,1], pattern:'pulse', color:'#ffd27a'} (a lamp in the window). render clip 'idle' or 'open'.",
    ops,
    gestures: [
      { op: 'gesture', kind: 'smoke_ring', from: 'chimney.tail', name: 'rings' },
      { op: 'gesture', kind: 'hatch', bone: 'door', angle: 95, name: 'door' },
      { op: 'gesture', kind: 'falling_leaves', from: [0, 7, 0], style: 'snow', radius: 3, name: 'snow' },
      { op: 'gesture', kind: 'fireflies', at: [0, 1.5, 3], radius: 2, name: 'fireflies' },
      { op: 'gesture', kind: 'blinker', at: { at: 'house.tail', offset: [0.95, -1.15, 1.9] }, facing: [0, 0, 1], pattern: 'pulse', color: '#ffd27a', name: 'lamp' },
    ] });
}

// =====================================================================================================
// TENT (1.5 m): an orange canvas ridge tent: two roof panels, a back wall, two front door flaps on bones flap.L/flap.R
// (hinged along their sloping edges), poles inside (front one on bone pole), guy ropes to pegs; clips idle and open
{
  const HW = 0.9, H = 1.45, L = 1.05, FZ = 1.065, phi = Math.atan2(HW, H), phd = phi / D2R, SL = Math.hypot(HW, H);
  const CANVAS = look('#e0913f', 'cloth'), CANVAS2 = look('#c97a2c', 'cloth'), ROPE = look('#d8c49a', 'cloth'), PEG = look('#8a5a2b', 'wood');
  const flap = (s) => {
    const n = s < 0 ? 'L' : 'R';
    // the left flap is the left half of the doorway: corners (-HW,0), (0,0), (0,H), inset a little from its free edges
    return [
      bone(`flap.${n}`, [s * HW, 0.01, FZ], [0, H, FZ], 'tent'),
      { op: 'set_joint', bone: `flap.${n}`, type: 'hinge', axis: 'roll', min: s < 0 ? -160 : 0, max: s < 0 ? 0 : 160 },
      slab(`flap_${n}`, [0, 0, FZ], [[s * (HW - 0.02), 0.01], [s * 0.01, 0.01], [s * 0.01, H - 0.05]], 0.025, `flap.${n}`, CANVAS2),
      box(`flap_${n}_tie`, [s * 0.2, 0.75, FZ + 0.015], [0.03, 0.12, 0.012], `flap.${n}`, ROPE),
    ];
  };
  const panel = (s) => box(`roof_${s > 0 ? 'R' : 'L'}`, [s * (HW / 2 + Math.cos(phi) * 0.0175), H / 2 + Math.sin(phi) * 0.0175, 0], [0.035, SL + 0.03, 2 * L], 'tent', CANVAS, { rotation: [0, 0, s * phd] });
  const guy = (sz) => { const top = [0, 1.62, sz * 0.98], peg = [0, 0.03, sz * 2.3]; return [cyl(`guy_${sz > 0 ? 'F' : 'B'}`, top, peg, 0.012, sz > 0 ? 'pole' : 'tent', ROPE, { segments: 6 }), cone(`peg_${sz > 0 ? 'F' : 'B'}`, [0, 0.1, sz * 2.32], [0, -0.0, sz * 2.32], 0.025, 0.006, 'tent', PEG, { segments: 6 })]; };
  const fl = flap(-1), fr = flap(1);
  const ops = [
    bone('tent', [0, 0, 0], [0, H, 0]),
    bone('pole', [0, 0, 0.98], [0, 1.62, 0.98], 'tent'),
    fl[0], fl[1], fr[0], fr[1],
    box('groundsheet', [0, 0.01, 0], [2 * HW + 0.15, 0.02, 2 * L + 0.1], 'tent', look('#5e6b4a', 'rubber')),
    panel(1), panel(-1),
    box('ridge_seam', [0, H + 0.005, 0], [0.07, 0.04, 2 * L + 0.02], 'tent', CANVAS2),
    slab('back_wall', [0, 0, -L + 0.03], [[-HW, 0.02], [HW, 0.02], [0, H - 0.02]], 0.03, 'tent', CANVAS2),
    cyl('pole_front', [0, 0.02, 0.98], [0, 1.62, 0.98], 0.025, 'pole', PEG, { segments: 8 }),
    ball('pole_knob_F', [0, 1.62, 0.98], 0.035, 'pole', PEG, { segments: 8 }),
    cyl('pole_back', [0, 0.02, -0.98], [0, 1.62, -0.98], 0.025, 'tent', PEG, { segments: 8 }),
    ball('pole_knob_B', [0, 1.62, -0.98], 0.035, 'tent', PEG, { segments: 8 }),
    box('bedroll', [0.3, 0.09, -0.1], [0.55, 0.14, 1.5], 'tent', look('#3f6fb0', 'cloth'), { round: 0.06 }),
    cyl('pillow', [0.08, 0.13, -0.72], [0.52, 0.13, -0.72], 0.08, 'tent', look('#f2ead8', 'cloth'), { segments: 10 }),
    ...guy(1), ...guy(-1),
    fl[2], fl[3], fr[2], fr[3],
    allow('pole_*', '*', 'the poles hold up the canvas'),
    allow('guy_*', '*', 'the guy ropes are tied to the pole tops and pegs'),
    allow('back_wall', 'roof_*', 'the back wall is sewn to the roof'),
    { op: 'add_clip', name: 'idle', duration: 3, interp: 'smooth', keys: { 'flap.L': [[0, 0], [0.8, -7], [1.5, -2], [2.2, -9], [3, 0]], 'flap.R': [[0, 0], [0.6, 4], [1.4, 9], [2.3, 3], [3, 0]] } },
    { op: 'add_clip', name: 'open', duration: 5, interp: 'smooth', keys: { 'flap.L': [[0, 0], [0.3, 0], [1.4, -150], [3.6, -150], [4.6, 0], [5, 0]], 'flap.R': [[0, 0], [0.5, 0], [1.6, 150], [3.4, 150], [4.4, 0], [5, 0]] } },
  ];
  base({ type: 'tent', aliases: ['camping_tent', 'ridge_tent', 'pup_tent'], height: 1.6,
    description: 'an orange canvas ridge tent (1.45 m to the ridge, poles 1.6 m; 1.8 x 2.1 m) on a groundsheet: two roof panels and a back wall, two front door flaps on bones flap.L (hinge along its sloping edge, 0..-160 opens) and flap.R (0..160 opens), wooden poles inside (the front one on bone pole), guy ropes to pegs, a blue bedroll inside; clips idle (the flaps stir in the wind) and open (the flaps fold open, hold, and close)',
    next: "make it act: gestures campfire {at:[1.1,0,1.8]} (a fire outside), symbols {style:'zzz', at:[0.3,0.9,0]} (someone asleep inside), hatch {bone:'flap.L', angle:150}, fireflies {at:[0,1,1.5], radius:1.5}, flag {pole:'pole'}. render clip 'open' to see it.",
    ops,
    gestures: [
      { op: 'gesture', kind: 'campfire', at: [1.1, 0, 1.8], name: 'campfire' },
      { op: 'gesture', kind: 'symbols', style: 'zzz', at: [0.3, 0.9, 0], name: 'sleeping' },
      { op: 'gesture', kind: 'hatch', bone: 'flap.L', angle: 150, name: 'flap' },
      { op: 'gesture', kind: 'fireflies', at: [0, 1, 1.5], radius: 1.5, name: 'fireflies' },
      { op: 'gesture', kind: 'flag', pole: 'pole', name: 'flag' },
    ] });
}

// =====================================================================================================
// FOUNTAIN (1.4 m): a round stone garden fountain: a hollow basin with water (solid 'water'), a pedestal with an upper
// bowl, a spout on bone spout; clip idle (a ring of arcs falls from the spout into the basin)
{
  const ops = [
    bone('basin', [0, 0, 0], [0, 0.45, 0]),
    bone('pedestal', [0, 0.38, 0], [0, 1.2, 0], 'basin'),
    bone('spout', [0, 1.3, 0], [0, 1.4, 0], 'pedestal'),
    lathe('basin_wall', [0, 0, 0], [0, 1, 0], [[0, 0], [0.84, 0], [0.88, 0.05], [0.84, 0.09], [0.82, 0.38], [0.88, 0.4], [0.88, 0.48], [0.7, 0.48], [0.7, 0.1], [0, 0.1]], 'basin', STONEL, { segments: 24 }),
    lathe('basin_trim', [0, 0, 0], [0, 1, 0], [[0.83, 0.18], [0.855, 0.18], [0.855, 0.24], [0.83, 0.24]], 'basin', STONE2, { segments: 24 }),
    cyl('water', [0, 0.1, 0], [0, 0.38, 0], 0.705, 'basin', WATER, { segments: 24 }),
    lathe('pedestal_col', [0, 0.36, 0], [0, 1.36, 0], [[0, 0], [0.2, 0], [0.18, 0.06], [0.1, 0.14], [0.08, 0.5], [0.12, 0.56], [0.1, 0.6], [0, 0.6]], 'pedestal', STONEL, { segments: 16 }),
    lathe('bowl', [0, 0.95, 0], [0, 1.95, 0], [[0, 0], [0.1, 0], [0.3, 0.1], [0.34, 0.15], [0.3, 0.15], [0.1, 0.06], [0, 0.06]], 'pedestal', STONEL, { segments: 20 }),
    cyl('bowl_fill', [0, 1.0, 0], [0, 1.085, 0], 0.27, 'pedestal', WATER, { segments: 20 }),
    lathe('finial', [0, 1.06, 0], [0, 2.06, 0], [[0, 0], [0.07, 0], [0.05, 0.05], [0.065, 0.1], [0.03, 0.19], [0, 0.19]], 'pedestal', STONE2, { segments: 12 }),
    cone('nozzle', [0, 1.22, 0], [0, 1.4, 0], 0.03, 0.016, 'spout', GOLD, { segments: 10 }),
    allow('water', 'pedestal_col', 'the pedestal stands in the pool'),
    allow('nozzle', 'finial', 'the nozzle sits in the finial'),
    { op: 'gesture', kind: 'fountain', name: 'idle', mode: 'ring', jets: 8, height: 0.15 },
  ];
  base({ type: 'fountain', aliases: ['garden_fountain', 'water_fountain', 'stone_fountain'], height: 1.4,
    description: 'a round stone garden fountain (1.35 m, 1.76 m across): a hollow basin with a pool of water (solid water, surface y 0.38), a pedestal with an upper bowl and a finial on bone pedestal, a brass nozzle on bone spout (tail y 1.4); clip idle (eight arcs of water rise 0.15 m and fall from the spout into the basin, with ripples, loops)',
    next: "make it act: gestures fountain {mode:'jet', height:0.5} (a tall column with an umbrella of spray), fountain {mode:'ring', jets:12, height:0.15} (keep height 0.12-0.2 or the arcs overshoot the basin), fountain {mode:'arc', dir:[0,0.4,1], height:0.1} (one arc), splash {at:[0.3,0.38,0.3]}, sparkle {at:[0,0.4,0.4]} (coins glint), fireflies {at:[0,1,0], radius:1}. render clip 'idle' to see it.",
    ops,
    gestures: [
      { op: 'gesture', kind: 'fountain', mode: 'jet', height: 0.5, name: 'jet' },
      { op: 'gesture', kind: 'fountain', mode: 'ring', jets: 12, height: 0.15, name: 'ring12' },
      { op: 'gesture', kind: 'fountain', mode: 'arc', dir: [0, 0.4, 1], height: 0.1, name: 'arc' },
      { op: 'gesture', kind: 'splash', at: [0.3, 0.38, 0.3], name: 'splash' },
      { op: 'gesture', kind: 'sparkle', at: [0, 0.4, 0.4], name: 'coins' },
      { op: 'gesture', kind: 'fireflies', at: [0, 1, 0], radius: 1, name: 'fireflies' },
    ] });
}

await run();
