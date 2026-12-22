// add_part: the kit's machine parts (kit/*.mjs) behind named parameters, placed on the real surface of a part by name
// (on / side / uv, see core/surface.js) so the caller never computes a facet, a normal or an axle length. Each part
// expands into ordinary ops (bones, joints, solids, allow rules) appended to the doc in one all-or-nothing step.
// Written for small local models first (one call = one finished, connected, correctly oriented assembly), and just
// as useful to a large one: placing detail on sloped hulls by hand was the slow part of every refinement pass.
import { createDoc, FACTION, ring, add, sub, scale, norm, cross, dot, axisVec, wheel, lamp, louvres, chevrons, boltRow, turretRing, hatch, exhaust, glassPane, boom, mechLeg, sensorHead, tiltNacelle, container, antenna, grabRail, lightBar, stowageBox, platePanels } from '../kit/index.mjs';
import { surfacePoint, trianglesOf, snapTo, rayHit, mirrorSide, sideOf } from '../core/surface.js';

const r5 = (v) => v.map((x) => Math.round(x * 1e5) / 1e5);
const MATS = ['armour', 'graphite', 'gunmetal', 'steel', 'signal', 'rubber'];

// Common placement params, shared by every surface part.
const PLACE = {
  on: 'part or bone name to sit on (its real surface is found by a ray)',
  side: 'left (+X) | right (-X) | top | bottom | front (+Z) | back (-Z) of that part',
  uv: '[u, v] 0..1 across that side (default [0.5, 0.5]); left/right: u back->front, v bottom->top; top: u right->left, v back->front; front/back: u right->left, v bottom->top',
  at: '[x,y,z] instead of on/side: a free point (then normal: the outward direction, default up)',
  offset: 'metres out from the surface (default 0)',
  mirror: 'true = also build the mirror image on the other side (names get .L/.R)',
  bone: 'bone that carries it (default: the bone of the surface it sits on)',
};
const P = (keys, own) => ({ ...Object.fromEntries(keys.map((k) => [k, PLACE[k]])), ...own });

export const PARTS = {
  // ---------- moving assemblies (each makes its own bone + joint) ----------
  wheel: { kind: 'moving', doc: 'A wheel (tyre, dish, hub cap, bolts) on its own spinning bone, with a stub axle reaching inboard to the parent\'s surface.',
    params: { name: 'bone + part name', parent: 'bone the axle is fixed to', at: 'wheel centre [x,y,z] (or on/side/uv: beside that surface)', radius: '0.35', width: '0.22', axis: 'spin axis (default x)', mirror: PLACE.mirror, color: 'tyre colour', bolts: 'bolt count on the hub (6); false = no bolt ring (saves ~430 tris a wheel)', hub: "{color, material}: the dish and hub cap's look (default gunmetal / graphite), e.g. {color:'#d8d8d8', material:'chrome'}", strutRadius: 'radius of the strut up to the body when the wheel hangs below it (default 0.16 x radius, at least 0.029 m)' },
    ex: { part: 'wheel', name: 'wheel_f', parent: 'body', at: [0.9, 0.35, 1.2], radius: 0.35, mirror: true },
    returns: 'bone; key it in add_clip: {<bone>: [[0,0],[2,360]]} rolls it forward', place: 'point', defSide: 'left' },
  turret: { kind: 'moving', doc: 'A complete turret: a slewing ring on a bone that turns about the surface normal, an armoured house, and a gun on its own elevation hinge (trunnion cheeks, mantlet, barrel). bare:true = the ring only (build your own on its bone, above `top`).',
    params: P(['on', 'side', 'uv', 'at'], { name: 'bone name (the gun bone is <name>_gun)', parent: 'default: the bone of the surface', radius: '0.6', height: '0.1', gun: 'true; false = house only (the default when the name says base, mount, platform, crane...)', barrel: 'barrel length (2.4 x radius)', bare: 'true = ring only', min: 'slew limit deg (omit = turns all the way)', max: 'slew limit deg' }),
    ex: { part: 'turret', name: 'turret', on: 'hull', side: 'top', radius: 0.6 },
    returns: 'bone (slew: key it in degrees), gun (elevation: NEGATIVE degrees raise it, -25..5), top', defSide: 'top' },
  hatch: { kind: 'moving', doc: 'A hinged panel (lid, door, ramp) lying on the surface, with knuckles and a pin; the hinge line runs through the anchor along `along`.',
    params: P(['on', 'side', 'uv', 'at', 'mirror'], { name: 'bone name', parent: 'default: the bone of the surface', size: '[across, length, thick] (default [0.6, 0.6, 0.04])', deg: 'opening angle (105)', along: 'hinge direction x|y|z (default: front-back on sides and top, left-right on front/back)', toward: 'direction from the hinge into the closed panel [x,y,z] (default: perpendicular to the hinge)' }),
    ex: { part: 'hatch', name: 'roof_hatch', on: 'cab', side: 'top', uv: [0.5, 0.3], size: [0.5, 0.5, 0.04] },
    returns: 'bone, open (the angle that opens it: key {<bone>: [[0,0],[1,<open>]]})', defSide: 'top' },
  boom: { kind: 'moving', doc: 'A luffing telescopic boom: a heel clevis on the parent, the boom on a hinge, telescoping stages on slides, a head with a sheave. Negative angles raise it.',
    params: { name: 'bone name', parent: 'bone it is hinged on', at: 'heel pivot [x,y,z] (or on/side/uv: standing on that surface)', dir: 'where it points [x,y,z] (default forward [0,0,1])', length: '3', size: '[width, height] (0.3, 0.36)', stages: 'number of telescoping stages (0-3, default 2)', min: '-70 (raised)', max: '0 (level)' },
    ex: { part: 'boom', name: 'boom', parent: 'house', at: [0, 2.0, -0.6], length: 3, stages: 2 },
    returns: 'bone (NEGATIVE degrees raise it), stages [{bone, ext}] (slide each stage 0..ext)', place: 'point', defSide: 'top' },
  leg: { kind: 'moving', doc: 'A mech leg: thigh, shin and foot hinges with an IK chain (ready for gait_clip), armour shells, joint drums, toes, a knee ram.',
    params: { name: 'leg name (with mirror, .L/.R are added)', parent: 'hip bone (required)', hip: '[x,y,z]', knee: '[x,y,z] (bent forward or back: that is the way it bends)', ankle: '[x,y,z]', toe: '[x,y,z] (forward of the ankle, at ground height)', width: '0.2', mirror: PLACE.mirror },
    ex: { part: 'leg', name: 'leg', parent: 'body', hip: [0.4, 1.3, 0], knee: [0.45, 0.75, 0.2], ankle: [0.45, 0.15, 0], toe: [0.45, 0.05, 0.3], mirror: true },
    returns: 'thigh, shin, foot, ik (walk it: gait_clip)', place: 'none' },
  sensor_head: { kind: 'moving', doc: 'A pan-and-tilt sensor head in a yoke, with lamp eyes, standing on the surface.',
    params: P(['on', 'side', 'uv', 'at'], { name: 'tilt bone name (the pan bone is <name>_pan)', parent: 'default: the bone of the surface', size: '[w, h, d] (0.36, 0.2, 0.26)', eyes: '2' }),
    ex: { part: 'sensor_head', name: 'head', on: 'body', side: 'top', uv: [0.5, 0.8] },
    returns: 'pan, tilt bones', defSide: 'top' },
  nacelle: { kind: 'moving', doc: 'A ducted fan that tilts about its centre (VTOL): duct, fan with blades, stators, a tilt drum in a bearing reaching inboard to the parent.',
    params: { name: 'bone name', parent: 'bone it is mounted on', at: 'fan centre [x,y,z] beside the parent (or on/side: beside that surface)', radius: '0.5', length: '1.4', mirror: PLACE.mirror },
    ex: { part: 'nacelle', name: 'fan', parent: 'body', at: [2.2, 1.8, 0], radius: 0.5, mirror: true },
    returns: 'bone, hover (the tilt angle that points the thrust down)', place: 'point', defSide: 'left' },
  exhaust: { kind: 'moving', doc: 'An exhaust stack: flange, pipe, glowing heat ring and a hinged rain cap that flaps.',
    params: P(['on', 'side', 'uv', 'at', 'mirror', 'bone'], { name: 'part name (the cap bone is <name>_cap)', h: '0.6', r: '0.07' }),
    ex: { part: 'exhaust', name: 'stack', on: 'deck', side: 'top', uv: [0.85, 0.3], h: 0.8 },
    returns: 'cap bone (key it 0..35 deg to flap)', defSide: 'top' },
  // ---------- surface detail (rigid on the bone of the surface) ----------
  lamp: { doc: 'A round lamp with a glowing lens, set into the surface.', params: P(['on', 'side', 'uv', 'at', 'mirror', 'bone'], { name: 'part name', r: '0.05', depth: '0.04' }),
    ex: { part: 'lamp', name: 'headlamp', on: 'body', side: 'front', uv: [0.8, 0.7], mirror: true }, defSide: 'front' },
  light_bar: { doc: 'A row of n lamps in a housing strip.', params: P(['on', 'side', 'uv', 'at', 'mirror', 'bone'], { name: 'part name', n: '4', length: '0.6', r: '0.035', along: 'strip direction x|y|z' }),
    ex: { part: 'light_bar', name: 'roof_lights', on: 'cab', side: 'front', uv: [0.5, 0.9], length: 0.7 }, defSide: 'front' },
  vent: { doc: 'A louvred vent: a frame and slanted slats.', params: P(['on', 'side', 'uv', 'at', 'mirror', 'bone'], { name: 'part name', size: '[length, width] (0.6, 0.3)', count: '6', along: 'slat run direction x|y|z' }),
    ex: { part: 'vent', name: 'engine_vent', on: 'body', side: 'top', uv: [0.5, 0.2], size: [0.6, 0.4] }, defSide: 'top' },
  hazard: { doc: 'Hazard chevron stripes.', params: P(['on', 'side', 'uv', 'at', 'mirror', 'bone'], { name: 'part name', size: '[length, height] (0.6, 0.12)', count: '4', along: 'x|y|z' }),
    ex: { part: 'hazard', name: 'stripes', on: 'body', side: 'back', uv: [0.5, 0.3] }, defSide: 'back' },
  antenna: { doc: 'A whip antenna: base boss, mast, tip.', params: P(['on', 'side', 'uv', 'at', 'mirror', 'bone'], { name: 'part name', h: 'height 0.9' }),
    ex: { part: 'antenna', name: 'aerial', on: 'body', side: 'top', uv: [0.8, 0.15] }, defSide: 'top' },
  grab_rail: { doc: 'A U-shaped grab rail standing off the surface.', params: P(['on', 'side', 'uv', 'at', 'mirror', 'bone'], { name: 'part name', length: '0.4', standoff: '0.07', along: 'x|y|z' }),
    ex: { part: 'grab_rail', name: 'handle', on: 'body', side: 'left', uv: [0.3, 0.7], mirror: true }, defSide: 'left' },
  stowage_box: { doc: 'A stowage box with lid and latches, sitting on the surface.', params: P(['on', 'side', 'uv', 'at', 'mirror', 'bone'], { name: 'part name', size: '[across, height, along] (0.3, 0.2, 0.5)', along: 'x|y|z' }),
    ex: { part: 'stowage_box', name: 'toolbox', on: 'deck', side: 'top', uv: [0.2, 0.3] }, defSide: 'top' },
  bolts: { doc: 'A row of bolt heads.', params: P(['on', 'side', 'uv', 'at', 'mirror', 'bone'], { name: 'part name', count: '6', spacing: '0.1', r: '0.011', along: 'x|y|z' }),
    ex: { part: 'bolts', name: 'seam_bolts', on: 'body', side: 'left', uv: [0.5, 0.9], count: 10 }, defSide: 'top' },
  plates: { doc: 'Armour plates with seams (nu x nv), optionally bolted, laid on the surface.', params: P(['on', 'side', 'uv', 'at', 'mirror', 'bone'], { name: 'part name', size: '[along, across] (1.0, 0.5)', nu: '2', nv: '1', bolts: 'true', material: MATS.join('|'), along: 'x|y|z' }),
    ex: { part: 'plates', name: 'side_armour', on: 'body', side: 'left', size: [2, 0.4], nu: 4, mirror: true }, defSide: 'left' },
  window: { doc: 'A glass pane laid on the surface (shrunk to fit the face if it runs past its edge).', params: P(['on', 'side', 'uv', 'at', 'mirror', 'bone'], { name: 'part name', size: '[along, across] (0.5, 0.3)', along: 'x|y|z', tint: 'clear (default, see-through) | dark (opaque tinted: windows on a solid body)' }),
    ex: { part: 'window', name: 'windscreen', on: 'cab', side: 'front', uv: [0.5, 0.7], size: [0.8, 0.35] }, defSide: 'front' },
  container: { doc: 'A ribbed cargo box with corner castings, standing on the surface.', params: P(['on', 'side', 'uv', 'at', 'bone'], { name: 'part name', size: '[w, h, l] (1, 0.8, 1.6)' }),
    ex: { part: 'container', name: 'cargo', on: 'bed', side: 'top', size: [1.2, 0.8, 2] }, defSide: 'top' },
  // ---------- plain shapes on a surface: a small model asked add_part for a 'cylinder' five times and a 'barrel' once,
  // and built a gun out of a stowage box and armour plates when it could not have one ----------
  box: { doc: 'A plain box standing on the surface (base on it, height out of it).', params: P(['on', 'side', 'uv', 'at', 'mirror', 'bone'], { name: 'part name', size: '[across, height (out of the surface), along] (0.3, 0.2, 0.4)', along: 'x|y|z', material: MATS.join('|') + ' or color', color: '#rrggbb' }),
    ex: { part: 'box', name: 'battery', on: 'hull', side: 'top', uv: [0.3, 0.2], size: [0.3, 0.2, 0.4] }, defSide: 'top' },
  cylinder: { doc: 'A plain cylinder sticking out of the surface (a barrel, post, pipe, mast); along:"x|y|z" lays it along the surface instead.', params: P(['on', 'side', 'uv', 'at', 'mirror', 'bone'], { name: 'part name', radius: '0.05', length: '0.5', along: 'lay it along x|y|z (default: out of the surface)', material: MATS.join('|') + ' or color', color: '#rrggbb' }),
    ex: { part: 'cylinder', name: 'barrel', on: 'gun_receiver', side: 'front', radius: 0.03, length: 0.8 }, defSide: 'front' },
  sphere: { doc: 'A plain sphere half set into the surface (a dome, knob, ball joint).', params: P(['on', 'side', 'uv', 'at', 'mirror', 'bone'], { name: 'part name', radius: '0.1', material: MATS.join('|') + ' or color', color: '#rrggbb' }),
    ex: { part: 'sphere', name: 'dome', on: 'hull', side: 'top', radius: 0.15 }, defSide: 'top' },
  gun: { kind: 'moving', doc: 'A machine gun on a pintle mount: a post on the surface, a swivel that turns about it (bone <name>_mount), and the gun on an elevation hinge (bone <name>): receiver, barrel with cooling jacket and muzzle, ammo box, spade grips, sight.',
    params: P(['on', 'side', 'uv', 'at', 'mirror'], { name: 'bone name of the gun (the swivel is <name>_mount)', parent: 'default: the bone of the surface', length: 'barrel length (0.9)', post: 'post height (0.22 x length/0.9)' }),
    ex: { part: 'gun', name: 'mg', on: 'hull', side: 'top', uv: [0.5, 0.3] },
    returns: 'mount (turn: key it in degrees), bone (elevation: NEGATIVE degrees raise it, -30..10)', defSide: 'top' },
};

export function partCatalog(names) {
  const want = names?.length ? names : Object.keys(PARTS);
  return want.map((n) => {
    const d = PARTS[n];
    if (!d) return `${n}: no such part (parts: ${Object.keys(PARTS).join(', ')})`;
    return `${n}${d.kind === 'moving' ? ' (makes its own bone)' : ''}: ${d.doc}\n  params: ${Object.entries(d.params).map(([k, v]) => `${k} - ${v}`).join('; ')}\n  example: ${JSON.stringify(d.ex)}${d.returns ? `\n  returns: ${d.returns}` : ''}`;
  }).join('\n');
}
export const PARTS_SUMMARY = `${Object.keys(PARTS).join(', ')}`;

const num = (v, d) => (v == null ? d : Number(v));
// 'x' | '-x' | '+y' | [x,y,z] -> unit vector
const axisOf = (v) => { if (typeof v === 'string') { const m = /^([+-]?)([xyz])$/i.exec(v.trim()); if (!m) throw new Error(`axis '${v}': x, y, z, -x, -y, -z or [x,y,z]`); const A = axisVec(m[2].toLowerCase()); return m[1] === '-' ? scale(A, -1) : A; } return norm(vec(v, 'axis')); };
const vec = (v, what) => {
  if (typeof v === 'string') { const m = v.match(/-?\d*\.?\d+(?:e[-+]?\d+)?/gi); if (m?.length === 3) v = m.map(Number); }
  if (!Array.isArray(v) || v.length !== 3 || v.some((x) => !Number.isFinite(Number(x)))) throw new Error(`${what}: expected [x, y, z], got ${JSON.stringify(v)}`);
  return v.map(Number);
};
const dirOf = (v, n) => {
  if (v == null) return null;
  const A = axisOf(v);
  const t = sub(A, scale(n, dot(A, n)));
  if (Math.hypot(...t) < 1e-6) throw new Error(`along ${JSON.stringify(v)} is straight out of the surface; give a direction across it`);
  return norm(t);
};
const swapSide = (n) => (typeof n === 'string' ? (n.endsWith('.L') ? n.slice(0, -2) + '.R' : n.endsWith('.R') ? n.slice(0, -2) + '.L' : n) : n);
const mx = (p, cx = 0) => (p ? [2 * cx - p[0], p[1], p[2]] : p);
// the X middle of what rides on a bone (or a part/group name): the plane a mirrored or 'outward' part is judged by
function centreX(built, name) {
  let lo = Infinity, hi = -Infinity;
  for (const p of built.parts) if (p.rigid === name || p.name === name || p.name.startsWith(`${name}_`)) for (let i = 0; i < p.positions.length; i += 3) { lo = Math.min(lo, p.positions[i]); hi = Math.max(hi, p.positions[i]); }
  return lo < Infinity ? (lo + hi) / 2 : 0;
}

// Where a surface part goes: {at, normal, along, bone, tris (the surface it sits on, for snapping)}.
function place(built, a, def) {
  if (a.on != null) {
    const s = surfacePoint(built, { on: a.on, side: a.side ?? def.defSide ?? 'top', uv: a.uv, offset: num(a.offset, 0) });
    return { at: s.point, normal: s.normal, along: a.along != null ? dirOf(a.along, s.normal) : s.along, bone: s.bone, tris: trianglesOf(built, a.on), surface: `${s.part} ${s.side}`, moved: s.moved };
  }
  if (a.at != null) {
    const at = vec(a.at, 'at');
    const normal = a.normal != null ? axisOf(a.normal) : a.side ? (() => { const [ax, sg] = sideOf(a.side); const n = [0, 0, 0]; n[ax] = sg; return n; })() : [0, 1, 0];
    const along = a.along != null ? dirOf(a.along, normal) : dirOf(Math.abs(normal[2]) > 0.9 ? 'x' : 'z', normal);
    return { at, normal, along, bone: nearestBone(built, at), tris: null, defaulted: true };
  }
  throw new Error('needs a place: on (a part or bone name) + side (+ uv), or at [x,y,z]');
}

// The bone of the built part nearest p (a part placed at a point with no bone named), else the first bone under the root.
// "Nearest" by distance to each part's box (a point on a big flat face is 8 corners away from every vertex of it),
// ties going to the bigger part: the structure, not a fitting that happens to be close.
function nearestBone(built, p) {
  let best = null, bd = Infinity, bv = 0;
  for (const part of built.parts) {
    const P = part.positions, lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < P.length; i += 3) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], P[i + k]); hi[k] = Math.max(hi[k], P[i + k]); }
    const d = Math.hypot(...[0, 1, 2].map((k) => Math.max(lo[k] - p[k], 0, p[k] - hi[k]))), v = (hi[0] - lo[0]) * (hi[1] - lo[1]) * (hi[2] - lo[2]);
    if (d < bd - 0.01 || (Math.abs(d - bd) <= 0.01 && v > bv)) { bd = d; bv = v; best = part; }
  }
  if (best?.rigid) return best.rigid;
  return built.bones.find((b) => b.parent)?.name || built.bones[0]?.name || null;
}

// The mirror image of the args (other side of X = 0).
function mirrorArgs(a, cx = 0) {
  const m = { ...a, name: a.name, parent: swapSide(a.parent), bone: swapSide(a.bone), on: swapSide(a.on) };
  if (a.on != null) {
    m.side = mirrorSide(a.side ?? PARTS[a.part].defSide ?? 'top');
    const ax = sideOf(m.side)[0], U = Array.isArray(a.uv) ? a.uv : [0.5, 0.5];
    m.uv = ax === 0 ? U : [1 - Number(U[0] ?? 0.5), U[1]]; // u runs along X on the top/bottom/front/back faces
  }
  for (const k of ['at', 'hip', 'knee', 'ankle', 'toe']) if (a[k] != null) m[k] = mx(vec(a[k], k), cx);
  for (const k of ['normal', 'dir', 'toward']) if (Array.isArray(a[k])) m[k] = mx(a[k]);
  return m;
}

// First hit from p along d on the parts of bone `b` (an axle, a pylon, a boom heel reaching to the structure).
function reachTo(built, b, p, d, max = 2.5) {
  let tris;
  try { tris = trianglesOf(built, b); } catch { return null; }
  const h = rayHit(tris, p, norm(d));
  return h && h.s <= max ? h.point : null;
}

function run(K, built, a, notes) {
  const d = PARTS[a.part];
  const name = a.name;
  if (!name || typeof name !== 'string') throw new Error('name: a new part name (letters, digits, _ .)');
  const parentOr = (pl) => {
    let b = a.parent || a.bone || pl?.bone;
    if (!b && a.at != null) { b = nearestBone(built, vec(a.at, 'at')); if (b) notes.push(`${name}: no parent given, so it hangs on '${b}' (the nearest part's bone); say parent to choose`); }
    if (!b) throw new Error('parent: the bone it attaches to (or put it on a surface with on)');
    return b;
  };
  const pl = d.place === 'none' || (d.place === 'point' && a.on == null) ? null : place(built, a, d);
  const atOr = (clear) => (a.on != null ? add(pl.at, scale(pl.normal, clear)) : vec(a.at, 'at')); // a point part given a surface: stand it off by `clear`
  // a turret, sensor head or boom given a wall stands on the top of that part by that edge and faces across it ("a crane
  // on the back": a 4B model put a turret on the back face, its top pointed backward, and a boom on it went into the hull)
  const topByEdge = () => {
    if (!pl || a.on == null || Math.abs(pl.normal[1]) >= 0.7) return pl;
    // by that edge, on the flat of the top: a sloped hull's rear deck tilted a turret back, and its boom went into the hull
    const [ax, sg] = sideOf(a.side ?? 'back'), at = (f) => (ax === 0 ? [sg > 0 ? 1 - f : f, 0.5] : [0.5, sg > 0 ? 1 - f : f]);
    let uv = at(0.14);
    for (let f = 0.14; f <= 0.5; f += 0.04) { try { const s = surfacePoint(built, { on: a.on, side: 'top', uv: at(f) }); uv = at(f); if (s.normal[1] > 0.97) break; } catch { /* a gap: step in */ } }
    notes.push(`${name}: a ${a.part} on the ${a.side} stands on the top of '${a.on}' by that edge${a.part === 'boom' ? ' and reaches across it; give dir to point it elsewhere' : ''}`);
    return { ...place(built, { ...a, side: 'top', uv }, PARTS[a.part]), across: r5(norm([-pl.normal[0], 0, -pl.normal[2]])) };
  };
  const bone = a.bone || pl?.bone;
  const out = { part: a.part, name };
  switch (a.part) {
    case 'wheel': {
      const R = num(a.radius, 0.35), w = num(a.width, 0.22), at = atOr(w / 2 + 0.04), parent = parentOr(pl);
      if (a.hub != null && (typeof a.hub !== 'object' || Array.isArray(a.hub))) throw new Error(`wheel hub: {color, material} for the dish and hub cap (e.g. {color:'#d8d8d8', material:'chrome'}), got ${JSON.stringify(a.hub)}`);
      if (a.strutRadius != null && !(Number(a.strutRadius) > 0)) throw new Error(`wheel strutRadius: a radius in metres > 0, got ${JSON.stringify(a.strutRadius)}`);
      const wo = { radius: R, width: w, bolts: a.bolts === false || a.bolts === 0 ? 0 : a.bolts == null || a.bolts === true ? 6 : Math.max(3, Math.round(num(a.bolts, 6))), ...(a.hub ? { hubLook: a.hub } : {}) };
      const spin = a.axis ?? 'x', A0 = axisOf(spin), A = dot(A0, sub(at, [centreX(built, parent), 0, 0])) < 0 ? scale(A0, -1) : A0; // geometry faces outward; the joint axis stays as given so one key turns both sides the same way
      K.bone(name, parent, at, add(at, scale(A, 0.2)));
      K.hinge(name, spin);
      const hit = reachTo(built, parent, at, scale(A, -1));
      if (hit && Math.hypot(...sub(hit, at)) > w / 2 + 0.02) { wheel(K, name, name, at, A, { ...wo, axle: { bone: parent, to: r5(add(hit, scale(A, -0.02))) } }); out.axle = `to ${parent} at ${JSON.stringify(r5(hit))}`; }
      else if (hit) wheel(K, name, name, at, A, wo);
      else { // the body is above (or above and inboard of) the axle line: a stub axle just inboard of the tyre, and a strut from its end to the body
        const P = add(at, scale(A, -(w / 2 + Math.max(0.06, R * 0.25)))), ar = a.strutRadius != null ? num(a.strutRadius) / 1.15 : Math.max(0.025, R * 0.4 * 0.35);
        const up = [0, 1, 0], dirs = [up, norm(add(up, scale(A, -1))), norm(add(up, scale(A, -2)))];
        const best = dirs.map((d) => ({ d, p: reachTo(built, parent, P, d, 2) })).filter((x) => x.p).sort((x, y) => Math.hypot(...sub(x.p, P)) - Math.hypot(...sub(y.p, P)))[0];
        wheel(K, name, name, at, A, { ...wo, axle: { bone: parent, to: r5(P) } });
        if (best) {
          K.cyl(`${name}_strut`, parent, r5(sub(P, scale(best.d, ar))), r5(add(best.p, scale(best.d, 0.02))), ar * 1.15, 'gunmetal', { segments: 12 });
          K.allow(`${name}_strut`, `${name}_axle`, 'strut on the stub axle');
          out.axle = `stub axle + strut up to ${parent} at ${JSON.stringify(r5(best.p))}`;
          if (Math.hypot(...sub(best.p, P)) > R) notes.push(`${name}: the strut to '${parent}' is ${Math.hypot(...sub(best.p, P)).toFixed(2)} m long; a wheel closer to the body looks sturdier`);
        } else notes.push(`${name}: nothing of '${parent}' above or inboard of the wheel, so it has only a stub axle and will float: move it next to or under the body`);
      }
      out.bone = name; out.spin = spin; break;
    }
    case 'turret': {
      const tp = topByEdge(), parent = a.parent || a.bone || tp?.bone || parentOr(pl), up = norm(tp.normal);
      // default size from the deck it stands on (0.6 m filled a small buggy's whole top): a third of its narrower span
      if (a.radius == null && a.on != null) { try { const T = trianglesOf(built, a.on), lo = [BIG, BIG], hi = [-BIG, -BIG]; for (const [p, t0] of T) for (let k = 0; k < 3; k++) { const i = p.indices[t0 + k] * 3; lo[0] = Math.min(lo[0], p.positions[i]); hi[0] = Math.max(hi[0], p.positions[i]); lo[1] = Math.min(lo[1], p.positions[i + 2]); hi[1] = Math.max(hi[1], p.positions[i + 2]); } a.radius = Math.round(Math.max(0.2, Math.min(0.6, 0.3 * Math.min(hi[0] - lo[0], hi[1] - lo[1]))) * 100) / 100; } catch { /* keep 0.6 */ } }
      const t = turretRing(K, name, parent, tp.at, { radius: num(a.radius, 0.6), height: num(a.height, 0.1), axis: r5(up), ...(a.min != null ? { min: num(a.min), max: num(a.max) } : {}) });
      out.bone = t.bone; out.top = r5(t.top);
      if (!a.bare && a.house !== false) {
        // house: an octagon tapering up; flat faces toward the front, so the gun's mantlet clears the front face
        const R = num(a.radius, 0.6), top = t.top, h = num(a.house_height, R * 0.5);
        K.hull(`${name}_house`, name, [...ring(add(top, scale(up, -0.004)), up, R * 0.86, 8, Math.PI / 8), ...ring(add(top, scale(up, h)), up, R * 0.66, 8, Math.PI / 8)], 'armour');
        // a turret named as a base or mount carries something else (a crane boom, a dish): no gun unless asked
        const gun = a.gun ?? !/base|mount|platform|crane|slew|ring|cab|pedestal|dish|radar/i.test(name);
        if (!gun) notes.push(`${name}: no gun (${a.gun === false ? "gun:false" : "its name says it is a base or mount"}); gun:true adds one`);
        if (gun) {
          const ref = Math.abs(up[2]) > 0.9 ? [0, 1, 0] : [0, 0, 1], fwd = norm(sub(ref, scale(up, dot(ref, up)))), side = norm(cross(up, fwd)), gb = `${name}_gun`;
          const face = R * 0.76 * Math.cos(Math.PI / 8), rm = R * 0.16, piv = add(add(top, scale(up, h * 0.5)), scale(fwd, face + rm + 0.006));
          const lm = R * 0.5, ct = Math.max(0.02, R * 0.05);
          let L = num(a.barrel, R * 2.4);
          // a cab or a mast ahead on the same body would take the barrel at rest: shorten it to clear (rays at the
          // barrel's axis and at its edges)
          const mr = Math.max(0.022, R * 0.1);
          const ahead = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].map(([s1, u1]) => reachTo(built, parent, add(add(add(piv, scale(fwd, rm)), scale(side, s1 * mr)), scale(up, u1 * mr)), fwd, L + 1)).filter(Boolean).map((p) => dot(sub(p, piv), fwd) - rm);
          if (ahead.length && Math.min(...ahead) < L + 0.05) { const was = L; L = Math.max(R * 0.4, Math.min(...ahead) - 0.06); notes.push(`${name}: barrel shortened from ${was.toFixed(2)} to ${L.toFixed(2)} m to clear what stands ahead of it on '${parent}'; move the turret or give barrel: to choose`); }
          K.bone(gb, name, r5(piv), r5(add(piv, scale(fwd, 0.3))));
          K.hinge(gb, r5(side), -25, 5); // about the turret's left axis: + tips the barrel down, - raises it
          // the mantlet is round about the trunnion, so it clears the house at every elevation
          K.cyl(`${gb}_mantlet`, gb, r5(add(piv, scale(side, -lm / 2))), r5(add(piv, scale(side, lm / 2))), rm, 'graphite', { segments: 20 });
          for (const s of [-1, 1]) { const c = add(add(piv, scale(side, s * (lm / 2 + 0.006 + ct / 2))), scale(fwd, -(face * 0.12))); K.hull(`${name}_cheek${s > 0 ? 'L' : 'R'}`, name, [-1, 1].flatMap((a1) => [-1, 1].flatMap((b1) => [-1, 1].map((c1) => add(add(add(c, scale(side, (a1 * ct) / 2)), scale(fwd, b1 * (rm + face * 0.12 + 0.02))), scale(up, c1 * rm * 0.9))))), 'gunmetal'); }
          K.cyl(`${name}_trunnion`, name, r5(add(piv, scale(side, -(lm / 2 + 0.01 + ct)))), r5(add(piv, scale(side, lm / 2 + 0.01 + ct))), Math.max(0.012, rm * 0.3), 'steel', { segments: 12 });
          K.allow(`${name}_trunnion`, `${gb}_mantlet`, 'trunnion pin through the mantlet');
          K.cyl(`${gb}_barrel`, gb, r5(add(piv, scale(fwd, rm * 0.5))), r5(add(piv, scale(fwd, rm + L))), Math.max(0.015, R * 0.07), 'gunmetal', { segments: 16 });
          K.cyl(`${gb}_muzzle`, gb, r5(add(piv, scale(fwd, rm + L - R * 0.2))), r5(add(piv, scale(fwd, rm + L + 0.004))), Math.max(0.022, R * 0.1), 'graphite', { segments: 16 });
          out.gun = gb;
        }
      }
      break;
    }
    case 'hatch': {
      const parent = parentOr(pl), [sw, sl, st] = a.size ? vec(a.size, 'size') : [0.6, 0.6, 0.04];
      const snap = (p) => (pl.tris ? snapTo(pl.tris, p, pl.normal) : p);
      const a0 = snap(add(pl.at, scale(pl.along, -sw / 2))), b0 = snap(add(pl.at, scale(pl.along, sw / 2)));
      const h = hatch(K, name, parent, r5(a0), r5(b0), { size: [sw, sl, st], opens: r5(pl.normal), deg: num(a.deg, 105), ...(a.toward ? { toward: vec(a.toward, 'toward') } : {}) });
      out.bone = h.bone; out.open = h.open; break;
    }
    case 'boom': {
      // "a crane on the back" means standing on the deck at the back, reaching forward over the body (a 4B model put
      // one on the back face and it stuck 4 m out behind the truck): a boom given a wall stands on the top of that
      // part by that edge and points across it
      const bp = topByEdge();
      const hb = a.size ? Number(a.size[1]) : 0.36, at = a.on != null ? add(bp.at, scale(bp.normal, hb * 0.6 + 0.03)) : vec(a.at, 'at'), parent = a.parent || a.bone || bp?.bone || parentOr(null);
      const dir = a.dir ? vec(a.dir, 'dir') : bp?.across || [0, 0, 1]; // on a deck: forward; by an edge: across the body
      const n = Math.max(0, Math.min(3, Math.round(num(a.stages, 2)))), L = num(a.length, 3);
      const stages = Array.from({ length: n }, (_, i) => ({ length: L * (0.83 - i * 0.13) }));
      const heel = reachTo(built, parent, at, bp ? scale(bp.normal, -1) : [0, -1, 0], 1.5);
      if (!heel) notes.push(`${name}: nothing of '${parent}' below the heel at ${JSON.stringify(at)}, so no heel bracket: put the heel just above the parent's top`);
      const B = boom(K, name, parent, at, dir, { length: L, size: a.size ? [Number(a.size[0]), Number(a.size[1])] : [0.3, 0.36], axis: 'x', min: num(a.min, -70), max: num(a.max, 0), stages, ...(heel ? { heelRoot: r5(heel) } : {}) });
      out.bone = name; out.stages = B.stages; break;
    }
    case 'leg': {
      const parent = parentOr(null);
      const L = mechLeg(K, name, parent, { hip: vec(a.hip, 'hip'), knee: vec(a.knee, 'knee'), ankle: vec(a.ankle, 'ankle'), toe: vec(a.toe, 'toe'), width: num(a.width, 0.2) });
      Object.assign(out, { thigh: L.thigh, shin: L.shin, foot: L.foot, ik: L.ik, target: L.target }); if (L.ramNote) notes.push(L.ramNote); break;
    }
    case 'sensor_head': {
      const sp = topByEdge(), parent = a.parent || a.bone || sp?.bone || parentOr(pl), h = sensorHead(K, name, parent, sp.at, { ...(a.size ? { size: vec(a.size, 'size') } : {}), eyes: num(a.eyes, 2) });
      out.pan = h.pan; out.tilt = h.tilt; break;
    }
    case 'nacelle': {
      const at = atOr(num(a.radius, 0.5) + 0.15), parent = parentOr(pl), inboard = at[0] >= centreX(built, parent) ? [-1, 0, 0] : [1, 0, 0];
      const root = reachTo(built, parent, at, inboard, 4);
      if (!root) throw new Error(`nothing of '${parent}' inboard of ${JSON.stringify(at)} to mount the nacelle on: put it beside the parent's side`);
      const T = tiltNacelle(K, name, parent, at, { radius: num(a.radius, 0.5), length: num(a.length, 1.4), inboard, pylonRoot: r5(root) });
      out.bone = T.bone; out.hover = T.hover; break;
    }
    case 'exhaust': { const e = exhaust(K, name, bone, pl.at, { h: num(a.h, 0.6), r: num(a.r, 0.07), up: r5(pl.normal) }); out.cap = e.cap; break; }
    case 'lamp': lamp(K, name, bone, pl.at, pl.normal, { r: num(a.r, 0.05), depth: num(a.depth, 0.04) }); break;
    case 'light_bar': lightBar(K, name, bone, pl.at, pl.normal, pl.along, { n: num(a.n, 4), length: num(a.length, 0.6), r: num(a.r, 0.035) }); break;
    case 'vent': louvres(K, name, bone, add(pl.at, scale(pl.normal, 0.001)), pl.normal, pl.along, a.size ? [Number(a.size[0]), Number(a.size[1])] : [0.6, 0.3], { count: num(a.count, 6) }); break;
    case 'hazard': chevrons(K, name, bone, add(pl.at, scale(pl.normal, 0.001)), pl.normal, pl.along, a.size ? [Number(a.size[0]), Number(a.size[1])] : [0.6, 0.12], { count: num(a.count, 4) }); break;
    case 'antenna': antenna(K, name, bone, pl.at, { h: num(a.h, 0.9), dir: r5(pl.normal) }); break;
    case 'grab_rail': {
      const L = num(a.length, 0.4), snap = (p) => (pl.tris ? snapTo(pl.tris, p, pl.normal) : p);
      grabRail(K, name, bone, snap(add(pl.at, scale(pl.along, -L / 2))), snap(add(pl.at, scale(pl.along, L / 2))), pl.normal, { standoff: num(a.standoff, 0.07) }); break;
    }
    case 'stowage_box': stowageBox(K, name, bone, pl.at, a.size ? vec(a.size, 'size') : [0.3, 0.2, 0.5], { up: pl.normal, along: pl.along }); break;
    case 'bolts': { const n = Math.max(1, Math.round(num(a.count, 6))), s = num(a.spacing, 0.1); boltRow(K, name, bone, add(pl.at, scale(pl.along, (-s * (n - 1)) / 2)), pl.normal, r5(scale(pl.along, s)), n, { r: num(a.r, 0.011) }); break; }
    case 'plates': case 'window': {
      let [su, sv] = a.size ? [Number(a.size[0]), Number(a.size[1])] : a.part === 'plates' ? [1.0, 0.5] : [0.5, 0.3];
      const V = norm(cross(pl.normal, pl.along)), C = (u, v) => { const p = add(add(pl.at, scale(pl.along, u * su)), scale(V, v * sv)); return pl.tris ? snapTo(pl.tris, p, pl.normal) : p; };
      // fit the face: a corner past its edge snaps onto the next face (a car's side window corner landed on the
      // windscreen slope and the pane twisted into the cabin, a sliver). Shrink until every corner sits on this face.
      if (pl.tris) {
        const onFace = (u, v) => { const p = add(add(pl.at, scale(pl.along, u * su)), scale(V, v * sv)), h = rayHit(pl.tris, add(p, scale(pl.normal, 0.3)), scale(pl.normal, -1)); return h && dot(h.normal, pl.normal) > 0.985 && Math.abs(h.s - 0.3) < 0.05; };
        const was = [su, sv];
        for (let i = 0; i < 12 && ![[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]].every(([u, v]) => onFace(u, v)); i++) { su *= 0.92; sv *= 0.92; }
        if (su < was[0] - 1e-6) notes.push(`${name}: [${was.map((x) => x.toFixed(2)).join(', ')}] ran past the edge of that face, so it is [${su.toFixed(2)}, ${sv.toFixed(2)}] to fit it`);
      }
      const quad = [C(-0.5, -0.5), C(0.5, -0.5), C(0.5, 0.5), C(-0.5, 0.5)].map(r5);
      if (a.part === 'plates') {
        const m = a.material ?? 'armour';
        if (!MATS.includes(m)) throw new Error(`material: one of ${MATS.join(', ')}`);
        platePanels(K, name, bone, quad, pl.normal, { nu: Math.round(num(a.nu, 2)), nv: Math.round(num(a.nv, 1)), bolts: a.bolts !== false, m, margin: Math.min(0.06, su * 0.04, sv * 0.08) });
      } else {
        glassPane(K, name, bone, quad, pl.normal, { inset: 0.002 });
        // tint 'dark': opaque tinted glass (on a solid body, clear glass shows the paint behind it: a red car's
        // windows came out pink)
        if (a.tint === 'dark') K.O('edit_solid', { name, set: { color: a.color || '#1c2733', material: 'gloss' } });
      }
      break;
    }
    case 'container': { const s = a.size ? vec(a.size, 'size') : [1, 0.8, 1.6]; container(K, name, bone, add(pl.at, scale(pl.normal, s[1] / 2 - 0.004)), s); break; }
    case 'box': case 'cylinder': case 'sphere': {
      const N = norm(pl.normal), U = pl.along, V = norm(cross(N, U)), m = a.material && !MATS.includes(a.material) && !String(a.material).startsWith('#') ? 'armour' : a.material || 'armour';
      const look = String(a.color || a.material || '').startsWith('#') ? { color: a.color || a.material, material: K.M('armour').material } : K.M(MATS.includes(m) ? m : 'armour');
      if (a.part === 'box') {
        const [sw, sh, sd] = a.size ? vec(a.size, 'size') : [0.3, 0.2, 0.4];
        K.O('add_solid', { name, kind: 'hull', points: [-1, 1].flatMap((i) => [-1, 1].flatMap((j) => [-0.004, sh].map((h) => r5(add(add(add(pl.at, scale(U, (i * sd) / 2)), scale(V, (j * sw) / 2)), scale(N, h)))))), bone, ...look });
      } else if (a.part === 'cylinder') {
        const R = num(a.radius, 0.05), L = num(a.length, 0.5);
        if (a.along != null) { const D = pl.along, c = add(pl.at, scale(N, R - 0.004)); K.O('add_solid', { name, kind: 'cylinder', from: r5(add(c, scale(D, -L / 2))), to: r5(add(c, scale(D, L / 2))), radius: R, segments: 16, bone, ...look }); }
        else K.O('add_solid', { name, kind: 'cylinder', from: r5(add(pl.at, scale(N, -0.006))), to: r5(add(pl.at, scale(N, L))), radius: R, segments: 16, bone, ...look });
      } else {
        const R = num(a.radius, 0.1);
        K.O('add_solid', { name, kind: 'sphere', center: r5(add(pl.at, scale(N, R * 0.35))), radius: R, segments: 20, bone, ...look });
      }
      break;
    }
    case 'gun': {
      // a pintle-mounted machine gun: post on the surface, a swivel bone turning about it, the gun on an elevation hinge
      const gp = topByEdge(), parent = a.parent || a.bone || gp?.bone || parentOr(pl), up = norm(gp.normal);
      const ref = Math.abs(up[2]) > 0.9 ? [0, 1, 0] : [0, 0, 1], fwd = norm(sub(ref, scale(up, dot(ref, up)))), side = norm(cross(up, fwd));
      const L = num(a.length, 0.9), s = L / 0.9, postH = num(a.post, 0.22 * s);
      // the trunnion sits high in the yoke (0.16 x scale above the swivel) so the receiver's rear clears the saddle when
      // the gun is raised 30 deg; the saddle joins the yoke cheeks to the swivel (one carried assembly)
      const base = gp.at, top = add(base, scale(up, postH)), piv = add(top, scale(up, 0.16 * s)), mount = `${name}_mount`;
      const obox = (n, b, c, [w, h, d], m) => K.hull(n, b, [-1, 1].flatMap((i) => [-1, 1].flatMap((j) => [-1, 1].map((k) => add(add(add(c, scale(fwd, (i * d) / 2)), scale(side, (j * w) / 2)), scale(up, (k * h) / 2))))), m);
      K.cyl(`${name}_foot`, parent, r5(add(base, scale(up, -0.005))), r5(add(base, scale(up, 0.03 * s))), 0.075 * s, 'graphite', { segments: 16 });
      K.cyl(`${name}_post`, parent, r5(add(base, scale(up, -0.005))), r5(top), 0.032 * s, 'gunmetal', { segments: 12 });
      K.bone(mount, parent, r5(top), r5(add(top, scale(fwd, 0.2))));
      K.hinge(mount, r5(up));
      K.cyl(`${mount}_swivel`, mount, r5(add(top, scale(up, -0.03 * s))), r5(add(top, scale(up, 0.03 * s))), 0.05 * s, 'graphite', { segments: 16 });
      K.allow(`${mount}_swivel`, `${name}_post`, 'swivel on its post', 2 * Math.PI * (0.05 * s) ** 2 * 0.03 * s * 1e6);
      obox(`${mount}_saddle`, mount, add(top, scale(up, 0.03 * s)), [0.17 * s, 0.02 * s, 0.07 * s], 'gunmetal');
      for (const sg of [-1, 1]) obox(`${mount}_yoke${sg > 0 ? 'L' : 'R'}`, mount, add(add(top, scale(up, 0.11 * s)), scale(side, sg * 0.075 * s)), [0.018 * s, 0.18 * s, 0.07 * s], 'gunmetal');
      K.cyl(`${mount}_pin`, mount, r5(add(piv, scale(side, -0.085 * s))), r5(add(piv, scale(side, 0.085 * s))), 0.014 * s, 'steel', { segments: 10 });
      K.bone(name, mount, r5(piv), r5(add(piv, scale(fwd, 0.3))));
      K.hinge(name, r5(side), -30, 10); // about its left axis: + tips the barrel down, - raises it
      obox(`${name}_receiver`, name, add(piv, scale(fwd, 0.06 * s)), [0.1 * s, 0.11 * s, 0.38 * s], 'graphite');
      K.allow(`${mount}_pin`, `${name}_receiver`, 'trunnion pin through the receiver');
      obox(`${name}_ammo`, name, add(add(piv, scale(side, 0.13 * s)), scale(fwd, 0.12 * s)), [0.09 * s, 0.1 * s, 0.11 * s], 'signal'); // outboard of the yoke cheeks
      obox(`${name}_feed`, name, add(add(piv, scale(side, 0.068 * s)), scale(fwd, 0.13 * s)), [0.05 * s, 0.04 * s, 0.06 * s], 'gunmetal'); // feed chute: ammo box to receiver, ahead of the cheek
      obox(`${name}_sight`, name, add(add(piv, scale(up, 0.07 * s)), scale(fwd, 0.1 * s)), [0.02 * s, 0.035 * s, 0.03 * s], 'gunmetal');
      const b0 = add(piv, scale(fwd, 0.2 * s));
      K.cyl(`${name}_jacket`, name, r5(add(b0, scale(fwd, -0.02 * s))), r5(add(b0, scale(fwd, 0.45 * L))), 0.032 * s, 'gunmetal', { segments: 14 });
      K.cyl(`${name}_barrel`, name, r5(add(b0, scale(fwd, 0.4 * L))), r5(add(b0, scale(fwd, L))), 0.017 * s, 'steel', { segments: 12 });
      K.cyl(`${name}_muzzle`, name, r5(add(b0, scale(fwd, L - 0.06 * s))), r5(add(b0, scale(fwd, L + 0.01 * s))), 0.026 * s, 'graphite', { segments: 12 });
      for (const sg of [-1, 1]) K.cyl(`${name}_grip${sg > 0 ? 'L' : 'R'}`, name, r5(add(add(piv, scale(fwd, -0.11 * s)), scale(side, sg * 0.035 * s))), r5(add(add(add(piv, scale(fwd, -0.22 * s)), scale(side, sg * 0.035 * s)), scale(up, -0.04 * s))), 0.012 * s, 'graphite', { segments: 8 });
      out.bone = name; out.mount = mount; out.at = r5(base);
      break;
    }
    default: throw new Error(`unknown part '${a.part}'`);
  }
  if (pl?.surface) out.on = pl.surface;
  if (pl?.moved) notes.push(`${name}: ${pl.moved}`);
  if (pl?.defaulted && !a.bone && d.kind !== 'moving') notes.push(`${name}: no bone given, so it rides on '${bone}' (the nearest part's bone)`);
  if (pl) { out.at = r5(pl.at); if (!a.bone && bone) out.bone ??= bone; }
  return out;
}

// The X reach of a solid op, as [x, half-width] pairs (boxes, cylinders and revolves about their axis, hull points).
function xExtent(o) {
  const out = [];
  if (o.center && o.size) out.push([o.center[0], Math.abs(o.size[0]) / 2]);
  else if (o.center && o.radius) out.push([o.center[0], o.radius]);
  const r = o.radius ?? (o.profile ? Math.max(...o.profile.map((p) => Math.abs(p[0]))) : 0);
  for (const k of ['from', 'to']) if (Array.isArray(o[k])) out.push([o[k][0], r]);
  for (const p of o.points || []) if (Array.isArray(p)) out.push([p[0], o.radius || 0]);
  if (o.pattern?.count && o.pattern.step) for (const [x, w] of [...out]) out.push([x + o.pattern.step[0] * (o.pattern.count - 1), w]);
  return out;
}

// ---------- free spots: a new part should not land inside an old one ----------
// Small models put everything at the default spot (the middle of a side): a turret went into the seats already there.
// Boxes are rough on purpose: enough to tell "inside the seat box" from "beside it".
const BIG = 1e9;
function opBox(o) {
  const lo = [BIG, BIG, BIG], hi = [-BIG, -BIG, -BIG];
  const grow = (p, r = 0) => { for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], p[k] - r); hi[k] = Math.max(hi[k], p[k] + r); } };
  if (o.center && o.size) { grow(o.center.map((c, k) => c - Math.abs(o.size[k]) / 2)); grow(o.center.map((c, k) => c + Math.abs(o.size[k]) / 2)); }
  else if (o.center && o.radius) grow(o.center, o.radius);
  const r = o.radius ?? (o.profile ? Math.max(...o.profile.map((p) => Math.abs(p[0]))) : 0);
  if (Array.isArray(o.from) && Array.isArray(o.to)) {
    // a cylinder or revolve reaches its radius only across its axis (a flat turret ring is not half a metre tall)
    const d = o.to.map((x, k) => x - o.from[k]), L = Math.hypot(...d) || 1, ext = d.map((x) => r * Math.sqrt(Math.max(0, 1 - (x / L) ** 2)));
    for (const p of [o.from, o.to]) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], p[k] - ext[k]); hi[k] = Math.max(hi[k], p[k] + ext[k]); }
  } else for (const k of ['from', 'to']) if (Array.isArray(o[k])) grow(o[k], r);
  for (const p of o.points || []) if (Array.isArray(p)) grow(p, o.radius || 0);
  return lo[0] < BIG ? { lo, hi } : null;
}
const meets = (a, b, pad = -0.005) => [0, 1, 2].every((k) => a.lo[k] < b.hi[k] + pad && b.lo[k] < a.hi[k] + pad);
// what a new part must keep out of: every built part but the surface it sits on, and not the thin ones (plates, decals,
// bolts: things are mounted on top of those)
function obstaclesFor(built, onParts) {
  const out = [];
  for (const p of built.parts) {
    if (onParts.has(p.name)) continue;
    const P = p.positions, lo = [BIG, BIG, BIG], hi = [-BIG, -BIG, -BIG];
    for (let i = 0; i < P.length; i += 3) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], P[i + k]); hi[k] = Math.max(hi[k], P[i + k]); }
    if (Math.min(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) < 0.03) continue;
    out.push({ name: p.name, lo, hi });
  }
  return out;
}
// The part's own boxes at uv (a dry run), and the first obstacle one of them lands in.
// Parts that stand on a surface need surface under all of their base (a turret moved to a free spot hung off the
// back of a hull): half the base's span, for each.
const FOOT = { gun: () => 0.07, turret: (a) => num(a.radius, 0.6) * 0.8, container: (a) => (a.size ? Math.min(Number(a.size[0]), Number(a.size[2] ?? a.size[0])) : 1) * 0.45, stowage_box: (a) => (a.size ? Math.min(Number(a.size[0]), Number(a.size[2] ?? a.size[0])) : 0.3) * 0.45, sensor_head: () => 0.14, exhaust: (a) => num(a.r, 0.07) * 1.5, hatch: (a) => (a.size ? Number(a.size[0]) : 0.6) * 0.45 };
function supported(built, a, uv) {
  const foot = FOOT[a.part]?.(a);
  if (!foot) return true;
  let s, T;
  try { s = surfacePoint(built, { on: a.on, side: a.side ?? PARTS[a.part].defSide ?? 'top', uv }); T = trianglesOf(built, a.on); } catch { return false; }
  const V = norm(cross(s.normal, s.along));
  return [[1, 0], [-1, 0], [0, 1], [0, -1]].every(([i, j]) => {
    const p = add(add(s.point, scale(s.along, i * foot)), scale(V, j * foot)), h = rayHit(T, add(p, scale(s.normal, 0.3)), scale(s.normal, -1));
    return h && Math.abs(h.s - 0.3) < 0.08;
  });
}
function landsIn(built, a, uv, palette, obs) {
  if (!supported(built, a, uv)) return { bad: true, edge: true };
  const dry = createDoc('dry', { prefix: 'kit_', palette, order: 'kind' });
  try { run(dry, built, { ...a, uv, mirror: false }, []); } catch { return { bad: true }; }
  const boxes = dry.doc().ops.filter((o) => o.op === 'add_solid').map(opBox).filter(Boolean);
  for (const b of boxes) { const o = obs.find((x) => meets(b, x)); if (o) return { hit: o.name }; }
  return { hit: null };
}
function freeSpot(built, a, palette) {
  let onParts;
  try { onParts = new Set(trianglesOf(built, a.on).map(([p]) => p.name)); } catch { return null; }
  const obs = obstaclesFor(built, onParts);
  const want = Array.isArray(a.uv) ? a.uv.map(Number) : [0.5, 0.5], here = landsIn(built, a, want, palette, obs);
  if (!here.edge && (here.bad || !here.hit)) return null;
  if (here.edge) here.hit = 'the edge (part of it would hang off)';
  if (Array.isArray(a.uv)) return { hit: here.hit, uv: null, asked: true }; // the model chose the spot: say so, do not search
  const t0 = Date.now(), late = () => Date.now() - t0 > 2500; // a search that cannot finish quickly gives up
  const steps = [0, 0.07, -0.07, 0.14, -0.14, 0.21, -0.21, 0.28, -0.28, 0.35, -0.35, 0.42, -0.42];
  const cands = steps.flatMap((du) => steps.map((dv) => [want[0] + du, want[1] + dv])).filter(([u, v]) => u >= 0.05 && u <= 0.95 && v >= 0.05 && v <= 0.95 && (u !== want[0] || v !== want[1]))
    .sort((p, q) => Math.hypot(p[0] - want[0], p[1] - want[1]) - Math.hypot(q[0] - want[0], q[1] - want[1]));
  for (const c of cands) { if (late()) break; const t = landsIn(built, a, c, palette, obs); if (!t.bad && !t.hit) return { hit: here.hit, uv: c.map((x) => Math.round(x * 100) / 100) }; }
  // a narrow gap the grid steps over (between seats and the edge of a deck): finer, along the two lines through the spot
  const line = [];
  for (let t = 0.05; t <= 0.951; t += 0.02) line.push([want[0], t], [t, want[1]]);
  line.sort((p, q) => Math.hypot(p[0] - want[0], p[1] - want[1]) - Math.hypot(q[0] - want[0], q[1] - want[1]));
  for (const c of line) { if (late()) break; const t = landsIn(built, a, c, palette, obs); if (!t.bad && !t.hit) return { hit: here.hit, uv: c.map((x) => Math.round(x * 100) / 100) }; }
  return { hit: here.hit, uv: null };
}

// add_part on an open doc: resolve, expand into ops, apply (all-or-nothing). Returns {ops, report, notes}.
// words small models reach for, mapped to the part that is meant
const PART_WORDS = { headlight: 'lamp', headlamp: 'lamp', light: 'lamp', spotlight: 'lamp', searchlight: 'lamp', lights: 'light_bar', lightbar: 'light_bar', door: 'hatch', lid: 'hatch', ramp: 'hatch', crane: 'boom', arm: 'boom', tyre: 'wheel', tire: 'wheel', vents: 'vent', grille: 'vent', grill: 'vent', louvre: 'vent', louver: 'vent', louvres: 'vent', stripes: 'hazard', chevrons: 'hazard', chevron: 'hazard', warning: 'hazard', aerial: 'antenna', radio: 'antenna', handle: 'grab_rail', rail: 'grab_rail', handrail: 'grab_rail', toolbox: 'stowage_box', storage: 'stowage_box', locker: 'stowage_box', barrel: 'cylinder', tube: 'cylinder', rod: 'cylinder', pole: 'cylinder', post: 'cylinder', cyl: 'cylinder', cube: 'box', block: 'box', slab: 'box', ball: 'sphere', dome: 'sphere', orb: 'sphere', machine_gun: 'gun', machinegun: 'gun', mg: 'gun', minigun: 'gun', weapon: 'gun', cannon: 'gun', autocannon: 'gun', rifle: 'gun', gun_mount: 'gun', crate: 'container', cargo: 'container', armour: 'plates', armor: 'plates', panel: 'plates', panels: 'plates', plate: 'plates', glass: 'window', windshield: 'window', windscreen: 'window', ring: 'turret', turret_ring: 'turret', head: 'sensor_head', camera: 'sensor_head', sensor: 'sensor_head', fan: 'nacelle', rotor: 'nacelle', engine: 'nacelle', thruster: 'nacelle', stack: 'exhaust', chimney: 'exhaust', pipe: 'exhaust', bolt: 'bolts', rivets: 'bolts' };
// Where it goes, read leniently at the boundary (IDEAL_TOOL 3.10): the commonest lite error was "at: expected [x, y, z],
// got undefined" (64 wheels with no at and no on). Points come as {x,y,z} or "x,y,z"; at may be called position / pos /
// center / location; at naming a part is on; on given a point is at; neither gives the biggest part's surface. Each
// reading is said, so the model learns the shape.
const POINT_KEYS = ['at', 'hip', 'knee', 'ankle', 'toe', 'dir'];
const AT_WORDS = ['position', 'pos', 'center', 'centre', 'location', 'point', 'where', 'place'];
function asPoint(v) {
  if (v && typeof v === 'object' && !Array.isArray(v)) {
    const g = (k) => v[k] ?? v[k.toUpperCase()];
    if ([g('x'), g('y'), g('z')].every((x) => x != null && Number.isFinite(Number(x)))) return [Number(g('x')), Number(g('y')), Number(g('z'))];
    return null;
  }
  if (typeof v === 'string') { // "1, 0.5, 2", "x=1 y=0.5 z=2", "(1,0.5,2)": three numbers and nothing else
    const re = /-?\d*\.?\d+(?:e[-+]?\d+)?/gi, m = v.match(re);
    if (m?.length === 3 && !v.replace(re, '').replace(/[\sxyz=:,;[\](){}"']/gi, '')) return m.map(Number);
  }
  return null;
}
function readPlace(a, built, state) {
  const notes = [], show = (v) => (typeof v === 'string' ? `'${v}'` : JSON.stringify(v));
  for (const k of POINT_KEYS) if (a[k] != null && !Array.isArray(a[k])) { const p = asPoint(a[k]); if (p) { notes.push(`${k} ${show(a[k])} read as [${p.join(', ')}]`); a[k] = p; } }
  if (a.at == null) for (const w of AT_WORDS) if (a[w] != null) {
    const p = Array.isArray(a[w]) && a[w].length === 3 ? a[w].map(Number) : asPoint(a[w]);
    if (p) { notes.push(`${w} read as at [${p.join(', ')}]`); a.at = p; delete a[w]; break; }
    if (typeof a[w] === 'string' && a.on == null) { notes.push(`${w} '${a[w]}' read as on '${a[w]}'`); a.on = a[w]; delete a[w]; break; }
  }
  if (a.uv != null && !Array.isArray(a.uv) && typeof a.uv === 'object' && a.uv.u != null) { a.uv = [Number(a.uv.u), Number(a.uv.v ?? 0.5)]; notes.push(`uv read as [${a.uv.join(', ')}]`); }
  const names = new Set([...built.parts.flatMap((p) => [p.name, p.rigid].filter(Boolean)), ...(state.bones || []).map((b) => b.name)]);
  // at naming a part ("at":"head") is on that part; on given a point is at that point
  if (typeof a.at === 'string' && names.has(a.at)) { notes.push(`at '${a.at}' is a part: read as on '${a.at}'`); if (a.on == null) a.on = a.at; delete a.at; }
  if (a.on != null && typeof a.on !== 'string') { const p = Array.isArray(a.on) && a.on.length === 3 ? a.on.map(Number) : asPoint(a.on); if (p) { notes.push(`on ${show(a.on)} is a point: read as at [${p.join(', ')}]`); a.at = p; delete a.on; } }
  // nothing said where: the side of the biggest part (wheels: its left side; say mirror for the right)
  const d = PARTS[a.part];
  if (a.on == null && a.at == null && d.place !== 'none' && built.parts.length) {
    const vol = (p) => { const P = p.positions; let lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]; for (let i = 0; i < P.length; i += 3) for (let c = 0; c < 3; c++) { lo[c] = Math.min(lo[c], P[i + c]); hi[c] = Math.max(hi[c], P[i + c]); } return (hi[0] - lo[0]) * (hi[1] - lo[1]) * (hi[2] - lo[2]); };
    const own = a.parent || a.bone, pool = built.parts.filter((p) => p.rigid && (!own || p.rigid === own));
    const big = (pool.length ? pool : built.parts.filter((p) => p.rigid)).sort((x, y) => vol(y) - vol(x))[0];
    if (big) { a.on = big.name; notes.push(`no at or on given: put on the ${a.side ?? d.defSide ?? 'top'} of '${big.name}' (the biggest part${own ? ` on '${own}'` : ''}); give at [x,y,z] or on + side + uv to choose`); }
  }
  return notes;
}
export async function addPart(fg, args) {
  const a = { ...args }, pre = [];
  // MCP clients send parameters the schema does not declare (size, count, radius...) as strings: "[1.25, 0.62]" made
  // every window and grille NaN. Parse JSON-looking values; names, sides and words stay strings.
  const WORDS = new Set(['doc', 'part', 'name', 'on', 'side', 'parent', 'bone', 'material', 'color', 'accent', 'along', 'axis', 'normal']);
  for (const [k, v] of Object.entries(a)) {
    if (WORDS.has(k) || typeof v !== 'string') continue;
    const t = v.trim();
    if (/^[\[{]/.test(t) || /^-?\d*\.?\d+(e[-+]?\d+)?$/i.test(t) || /^(true|false)$/.test(t)) { try { a[k] = JSON.parse(t); } catch { /* leave it */ } }
    else if (/^-?\d*\.?\d+(\s*,\s*-?\d*\.?\d+)+$/.test(t)) a[k] = t.split(',').map(Number); // "0.5, 0.6"
  }
  for (const k of POINT_KEYS) if (typeof args[k] === 'string' && Array.isArray(a[k])) pre.push(`${k} '${args[k]}' read as [${a[k].join(', ')}]`);
  const w = String(a.part ?? '').toLowerCase().replace(/[\s-]+/g, '_');
  if (!PARTS[a.part] && PARTS[w]) a.part = w;
  else if (!PARTS[a.part] && PART_WORDS[w]) { pre.push(`part '${args.part}' read as '${PART_WORDS[w]}'`); a.part = PART_WORDS[w]; }
  if (!a.part || !PARTS[a.part]) {
    const close = Object.keys(PARTS).find((n) => a.part && (n.includes(String(a.part).toLowerCase()) || String(a.part).toLowerCase().includes(n)));
    throw new Error(`part '${a.part}': ${close ? `did you mean '${close}'? ` : ''}parts: ${PARTS_SUMMARY}. guide {topic:'parts'} lists their params.`);
  }
  const built = await fg.build();
  pre.push(...readPlace(a, built, fg.state));
  const have = new Set(Object.keys(fg.state.materials || {}));
  const palette = { ...FACTION.colors, ...(a.color ? { armour: a.color, rubber: a.part === 'wheel' ? a.color : FACTION.colors.rubber } : {}), ...(a.accent ? { signal: a.accent } : {}) };
  const K = createDoc(fg.name || 'doc', { prefix: 'kit_', palette, order: 'kind' }); // 'kind': bones, joints, solids, then the allow rules that name them
  const missing = FACTION.materials.filter(([n]) => !have.has(`kit_${n}`));
  for (const n of Object.keys(FACTION.extra)) if (have.has(`kit_${n}`)) K.defined.add(n);
  for (const [n] of FACTION.materials) if (have.has(`kit_${n}`)) K.defined.add(n);
  if (missing.length) K.materials(missing);
  const notes = [...pre], made = [];
  // the spot taken? no uv given: move to the nearest free one; a uv given: keep it and say where it would fit
  if (a.on != null && PARTS[a.part].place !== 'none' && a.at == null) {
    const f = freeSpot(built, a, palette);
    if (f && a.uv == null && f.uv) { notes.push(`${a.name}: ${/^the edge/.test(f.hit) ? 'there it would hang off the edge' : `the middle of that side is taken by '${f.hit}'`}, so it went to the nearest free spot, uv [${f.uv.join(', ')}]`); a.uv = f.uv; }
    else if (f) notes.push(`${a.name}: at uv [${(a.uv || [0.5, 0.5]).join(', ')}] it ${/^the edge/.test(f.hit) ? 'hangs off the edge' : `lands in '${f.hit}'`}${f.uv ? `; free nearby: uv [${f.uv.join(', ')}]` : f.asked ? '; leave uv out and add_part finds the nearest free spot' : '; no free spot on that side for a part this size: make it smaller, or use another side or part'}`);
  }
  // mirror on the centre line makes two copies in one place: a small model put a mirrored turret on the middle of a
  // hull (it copied mirror:true from a lamp example) and then spent its turns on the 67 overlaps that followed. A dry
  // run of the first copy says whether it reaches across X = 0; if so, one copy is built.
  const cxm = a.mirror ? centreX(built, a.on ?? a.parent ?? a.bone ?? 'body') : 0;
  if (a.mirror) {
    const dry = createDoc('dry', { prefix: 'kit_', palette, order: 'kind' });
    let lo = Infinity, hi = -Infinity;
    try {
      run(dry, built, { ...a, name: `${a.name.replace(/\.[LR]$/, '')}.L` }, []);
      for (const o of dry.doc().ops) if (o.op === 'add_solid') for (const [x, r] of xExtent(o)) { lo = Math.min(lo, x - r); hi = Math.max(hi, x + r); }
    } catch { /* the real run reports it */ }
    if (lo < cxm + 0.005 && hi > cxm - 0.005) {
      notes.push(`${a.name}: it sits across the centre line (x ${lo.toFixed(2)}..${hi.toFixed(2)}), so mirror made ONE, not two in the same place; to have two, give uv or at off the centre`);
      a.mirror = false;
    }
  }
  const sides = a.mirror ? [a, mirrorArgs(a, cxm)] : [a];
  if (a.mirror) { // name the two sides by where they end up
    const x0 = (() => { try { return (a.on != null ? place(built, a, PARTS[a.part]).at[0] : vec(a.at ?? a.hip, 'at')[0]) - cxm; } catch { return 1; } })();
    const base = a.name.replace(/\.[LR]$/, '');
    sides[0].name = `${base}.${x0 >= 0 ? 'L' : 'R'}`; sides[1].name = `${base}.${x0 >= 0 ? 'R' : 'L'}`;
  }
  for (const s of sides) {
    try { made.push(run(K, built, s, notes)); } catch (e) { throw new Error(`add_part ${a.part}${a.mirror ? ` (${s.name})` : ''}: ${e.message}\n${partCatalog([a.part])}`); }
  }
  return { ops: K.doc().ops, made, notes };
}
