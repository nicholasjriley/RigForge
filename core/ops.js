// The op registry. A document is { format, name, ops: [ {op:'name', ...params}, ... ] }.
// State is ALWAYS the replay of the op list, so undo = drop the last op, and an AI can rewrite any step.
import { TEMPLATES, buildTemplateFull } from './skeleton.js';
import { starterFlesh, templateLegs } from './creatures.js';
import { SPRING_OPS, templateSprings } from './springs.js';
import { MORPH_OPS } from './morphs.js';
import { COLLIDER_OPS } from './colliders.js';
import { SOCKET_OPS } from './sockets.js';
import { LOD_OPS } from './lod.js';
import { HAND_OPS } from './hands.js';
import { HEAD_OPS } from './heads.js';
import { PEOPLE_OPS, usePeopleColors, usePeopleOps, motionClip, PERSON_WAYS, PERSON_MOVES } from './people/index.js';
import { makeMembraneOps, isWeb } from './membrane.js';
import { makeWingOps } from './plumage.js';
import { makeCloudOps } from './clouds.js';
import { makeInsideOps } from './insides.js';
import { makeAirborneOps } from './airborne.js';
import { makeRopeOps } from './ropes.js';
import { makeFaceOps } from './faces.js';
import { makeSkinOps } from './skinmap.js';
import { checkTube, mirrorTube } from './tube.js';
import { INCLUDE_OPS, setReplay } from './include.js';
import { makeCopyOps } from './copybody.js';
import { makeCreatureHeadOps } from './creaturehead.js';
import { checkIris, IRIS_DOC } from './iris.js';
import { BUILDING_OPS } from './building.js';
import { DESTRUCT_OPS } from './destruct-ops.js';
import { CITY_OPS } from './city.js';
import { BEAT_OPS } from './beats.js';
import { GESTURE_OPS, gestureDocs } from './gestures/index.js';
import { SHAPE_KINDS } from './sdf.js';
import { mirrorName, closestName, add, lerp, dist, ringRotation } from './math.js';
import { MECH_OPS, clipReport, checkClipKeys, proceduralCoverage } from './mech.js';
import { clipSampler, spreadPose } from './anim.js';
import { applyVisible } from './visibility.js';
import { checkLayerSettings } from './layers.js';
import { MATERIAL_PRESETS, MATERIAL_FIELDS, checkMaterialFields } from './material.js';
import { clipMaterialsParam, materialSwapKeys } from './mattrack.js';
import { checkText, textPolygons } from './font.js';
import { CONTRACT_OPS } from './contract.js';
import { checkRingHull } from './facet.js';
import { birdOps } from '../kit/bird.mjs';
import { attachModule, ctxFromState, MODULES } from '../kit/modules.mjs';

export const COLORS = {
  skin: '#e8b48f', darkskin: '#8a5a3c', goblin: '#7fa650', orc: '#5f7f3a', red: '#c8352e', orange: '#e07b28',
  yellow: '#e8c33a', green: '#4f9a3c', blue: '#3567c8', navy: '#22345e', purple: '#7a44b0', pink: '#e58fb0',
  white: '#f2f0ea', black: '#1c1b1e', grey: '#8d8f94', gray: '#8d8f94', brown: '#7a4f2c', leather: '#6b4423',
  steel: '#a9b0b8', iron: '#5d6066', gold: '#d4a73a', bone: '#e9dfc4', cloth: '#8a7f6a', fur: '#8b6b4a', eye: '#f5f2e8', pupil: '#121014',
};

export function newState() {
  return {
    bones: [], shapes: [], solids: [], clips: [], weightEdits: [], materials: {}, morphs: [], sockets: [], hands: [], poses: {}, marks: [],
    settings: { detail: null, maxTris: 12000, smoothWeights: 3, maxInfluences: 4, minWeight: 0.01, ownership: 3, reach: 3.5, textures: 'vertex', textureSize: 1024, ao: 1 },
    counters: {},
  };
}

// ---------- param specs ----------
// type: number | string | bool | point | vec3 | radius | color | enum | object | array | strings
const P = {
  mirror: { type: 'bool', default: false, desc: 'Also apply to the mirrored side (.L<->.R names, x -> -x).' },
  point: (desc) => ({ type: 'point', desc: desc + ' Point: [x,y,z] metres, or a joint ref "bone.head" / "bone.tail" / "bone.mid" / "bone@0.3" (fraction along bone), or {at: ref, offset:[x,y,z]}.' }),
  color: { type: 'color', desc: 'Hex "#rrggbb", [r,g,b] 0-1, or a name: ' + Object.keys(COLORS).join(', ') + '.' },
};
// Surface material (PBR) fields, shared by shapes, flesh_bone and solids. See core/material.js.
const matParams = {
  material: { type: 'string', desc: 'Surface: a preset (' + Object.keys(MATERIAL_PRESETS).join(', ') + ') or a name from add_material. Default flesh (rough skin-like) / hard (solids).' },
  metal: { type: 'number', desc: 'Override metalness 0..1.' },
  rough: { type: 'number', desc: 'Override roughness 0..1 (0 = mirror, 1 = chalk).' },
  emissive: { type: 'color', desc: "Glow colour; 'self' = the shape's own colour (lights, eyes, screens)." },
  glow: { type: 'number', desc: 'Emissive strength (default 1 when emissive is set; 0 = off). Above 1 a plain GLB clamps each channel at 1, so the colour washes toward white (#27e0c8 x 1.3 exports #33ffff; check glow-washed): keep glow <= 1 and pick a brighter colour, or set settings {glowStrength: true} to keep the hue (KHR_materials_emissive_strength).' },
  opacity: { type: 'number', desc: 'Below 1 = see-through (glTF alpha blend): canopies, visors, windows. Give glass a shell (boolean out the inside) so what is behind it is not inside it. Not in settings.textures "bake", which has one opaque material.' },
};

const shapeParams = {
  id: { type: 'string', desc: 'Unique id (auto if omitted). Use it with edit_shape/remove_shape.' },
  kind: { type: 'enum', enum: Object.keys(SHAPE_KINDS), required: true, desc: 'Shape kind. Fields per kind: ' + Object.entries(SHAPE_KINDS).map(([k, v]) => `${k}(${v})`).join('; ') },
  center: P.point('Centre (sphere, ellipsoid, box, torus).'),
  from: P.point('Start point (capsule, cone, cylinder).'),
  to: P.point('End point (capsule, cone, cylinder).'),
  radius: { type: 'radius', desc: 'Radius in metres; capsule accepts [r_from, r_to] for taper.' },
  tipRadius: { type: 'number', desc: 'Cone tip radius.' },
  radii: { type: 'vec3', desc: 'Ellipsoid radii [rx, ry, rz].' },
  size: { type: 'vec3', desc: 'Box full size [x, y, z].' },
  thickness: { type: 'number', desc: 'Torus tube radius.' },
  rounding: { type: 'number', desc: 'Edge rounding radius (box, cylinder).' },
  rotation: { type: 'vec3', desc: 'Euler XYZ degrees.' },
  sections: { type: 'array', desc: 'loft: cross-sections along the axis, [[t, rx, rz, power?, ox?, oz?], ...]: t 0..1 from `from` to `to`; rx / rz = half-width to the side / to the front (metres); power 2 = ellipse, 3-6 = boxier (a coat front); ox / oz shift the centre (a belly forward, a seat back). Interpolated smoothly: a tailored silhouette instead of blended balls.' },
  front: { type: 'dir', desc: 'loft: the direction its local z ("front") faces, [x,y,z] or "z", "-x"... (default +Z, the character\'s front).' },
  power: { type: 'number', desc: 'loft: default section exponent (2 ellipse .. 6 rounded rectangle).' },
  via: { type: 'array', desc: 'loft: points (joint refs allowed) the axis bends through on its way from `from` to `to`: a smooth curve instead of a straight line, sections spaced by length along it and turning with it. ONE loft through a neck\'s or tail\'s joints (with bones: [its bones]) is smooth where a capsule or loft per bone swells at every joint.' },
  folds: { type: 'object', desc: 'loft drape: {count, depth, from, to, phase}: the outline ripples `count` times round the axis by `depth` (0.05 = 5% of the radius), growing from t=`from` (none) to t=`to` (full): skirt and coat hems.' },
  camber: { type: 'number', desc: 'loft: a thin sheet (small rz) bows across its width: the middle of each section sits camber x its half-width rx toward front (negative = away), the side edges stay put. A sail, a wing panel, a cupped leaf or a curved plate without shifting stations. -1 to 1.' },
  iris: { type: 'object', desc: IRIS_DOC },
  displace: { type: 'object', desc: 'Push the surface in and out with noise: {amp (m), scale (m, default 4 x amp), octaves, stretch:[x,y,z], seed}: fur clumps, rumpled cloth, rough rock.' },
  mode: { type: 'enum', enum: ['add', 'subtract', 'intersect', 'paint'], default: 'add', desc: 'add = smooth-union flesh; subtract = carve (eye sockets, mouth); intersect; paint = colour and/or material only (bands, spots, a glowing panel), no geometry change.' },
  blend: { type: 'number', desc: 'Smooth-blend radius in metres (default 0.02 at any size; 0.05+ for soft organic joins). A shape smaller than its blend melts into its neighbours: give small parts (eyes, buttons, thin rods) about 0.4 x their radius (check warns blend-melts).' },
  color: P.color,
  ...matParams,
  bone: { type: 'string', desc: "Bone that owns this flesh (skinning hint: where a nearer bone pulls harder, the heat weights may still give it the skin, and check warns skin-not-own-bone; bones:['head'] pins it). Auto = nearest bone; a loft without bone is skinned by whichever bones it passes (a coat body over hips, spine and chest)." },
  bones: { type: 'strings', desc: 'For a shape that spans several bones (a loft coat body: ["hips","spine","chest","upperLeg.L","upperLeg.R"]): each bit of its skin follows the nearest of these bones. Use instead of bone.' },
  rigid: { type: 'bool', desc: 'Mechanical part: the mesh moves 100% with `bone` (no blended skin). Rigid shapes default to their own group per bone ("rigid_<bone>"), so each bone gets its own watertight part.' },
  group: { type: 'string', desc: 'Mesh group (default "body", or "rigid_<bone>" for rigid shapes); each group polygonises to its own watertight mesh (e.g. "body", "hair").' },
  mesh: { type: 'enum', enum: ['sdf', 'solid'], desc: "straight loft + rigid only (no via: a curved loft is refused; for a coil use add_solid kind 'helix'). solid = mesh this loft straight from its sections (segments round, rings between stations, flat ends) instead of through voxels: a thin plate (a wing panel, a tail feather, a blade) keeps its exact outline at a few dozen triangles, where voxels cannot hold it under ~700. Every add shape of its group must be such a loft (they are unioned; paint still colours them); otherwise check warns (mesh-solid) and the group is voxel-meshed as before." },
  segments: { type: 'number', desc: 'mesh: points round a section (default 12; 8 for a flat plate).' },
  rings: { type: 'number', desc: 'mesh: rings between stations (default 3; more = smoother along the axis).' },
  facet: { type: 'any', desc: "settings.style 'faceted' only: this shape's own detail, {sides (points per ring), rings (rings along it), over (how far a limb end is pushed past its joint, in radii; default 0.5)}, instead of what the budget gives it; false = leave it out of the faceted model." },
  mirror: P.mirror,
};

// a shape's own faceted detail (settings.style 'faceted'): false, or {sides, rings, over}
function checkFacet(v) {
  if (v == null || v === false) return;
  const bad = () => new Error(`facet: false (leave the shape out of the faceted model) or {sides: 3-32, rings: 1-16, over: radii >= 0} (got ${JSON.stringify(v)})`);
  if (typeof v !== 'object' || Array.isArray(v)) throw bad();
  for (const k of Object.keys(v)) if (!['sides', 'rings', 'over'].includes(k)) throw bad();
  if (v.sides != null && !(Number.isInteger(v.sides) && v.sides >= 3 && v.sides <= 32)) throw bad();
  if (v.rings != null && !(Number.isInteger(v.rings) && v.rings >= 1 && v.rings <= 16)) throw bad();
  if (v.over != null && !(v.over >= 0)) throw bad();
}
// mesh:'solid' meshes a STRAIGHT loft from its sections; a curved one (via) used to be voxel-meshed silently and break up
const MESH_VIA = "mesh:'solid' meshes straight lofts only: this loft bends through via. Drop via (one straight solid loft per straight run, or several lofts), or drop mesh:'solid' (voxel mesh: give the group a fine groupDetail). For a coil or spring use add_solid {kind:'helix', from, to, radius, thickness, turns}";
// loft sections / folds / displace validation (add_shape, edit_shape)
function checkVia(state, p) {
  if (p.via == null) return;
  if (p.kind !== 'loft') throw new Error(`via: only a loft bends through points (this is a ${p.kind})`);
  if (!Array.isArray(p.via) || !p.via.length || p.via.length > 64) throw new Error('loft.via: 1 to 64 points (joint refs allowed) between from and to');
  for (const q of p.via) checkRef(state, q);
}
function checkShapeExtras(p) {
  if (p.sections != null) {
    if (!Array.isArray(p.sections) || p.sections.length < 2) throw new Error('loft.sections: at least 2 sections [[t, rx, rz, power?, ox?, oz?], ...]');
    let last = -1;
    for (const q of p.sections) {
      if (!Array.isArray(q) || q.length < 2 || q.length > 6 || q.some((v) => typeof v !== 'number')) throw new Error(`loft.sections: each is [t, rx, rz, power?, ox?, oz?] numbers (got ${JSON.stringify(q)})`);
      if (q[0] < 0 || q[0] > 1 || q[0] <= last) throw new Error(`loft.sections: t must rise from 0 to 1 (got ${q[0]} after ${last})`);
      if (!(q[1] > 0) || !((q[2] ?? q[1]) > 0)) throw new Error(`loft.sections: radii must be > 0 (got ${JSON.stringify(q)})`);
      if (q[3] != null && q[3] < 1) throw new Error('loft.sections: power must be >= 1 (2 = ellipse)');
      last = q[0];
    }
  }
  if (p.folds != null && !(p.folds.count >= 1 && Math.abs(p.folds.depth) < 0.6)) throw new Error('folds: {count >= 1, depth (fraction of the radius, under 0.6), from, to, phase}');
  if (p.displace != null && !(p.displace.amp > 0)) throw new Error('displace: {amp (metres, > 0), scale, octaves, stretch:[x,y,z], seed}');
  if (p.camber != null && (p.kind !== 'loft' || !(Math.abs(p.camber) <= 1))) throw new Error(p.kind !== 'loft' ? `camber: only a loft bows across its width (this is a ${p.kind})` : 'loft.camber: -1 to 1 (a share of each section\'s half-width rx)');
  checkFacet(p.facet);
  if (p.front != null && !(typeof p.front === 'string' ? ['x', 'y', 'z', '-x', '-y', '-z'].includes(p.front) : Array.isArray(p.front) && p.front.length === 3)) throw new Error('front: [x,y,z] or an axis "x".."-z"');
}
// required fields per solid kind (add_solid and edit_solid)
const SOLID_NEED = { torus: ['center', 'radius', 'thickness'], box: ['center', 'size'], sphere: ['center', 'radius'], cylinder: ['from', 'to', 'radius'], cone: ['from', 'to', 'radius'], extrude: ['center', 'profile', 'depth'], revolve: ['from', 'to', 'profile'], hull: [], text: ['center', 'text', 'height', 'depth'], helix: ['from', 'to', 'radius', 'thickness'], tube: ['points'] };
const solidParams = {
  name: { type: 'string', required: true, desc: 'Unique solid name, e.g. "sword", "helmet".' },
  kind: { type: 'enum', enum: ['box', 'sphere', 'cylinder', 'cone', 'torus', 'extrude', 'revolve', 'hull', 'helix', 'tube'], required: true, desc: 'box/sphere/cylinder/cone primitives; tube = ONE closed skin along a smooth curve {points: [root .. tip], radii: [one per point; 0 at the end = a sharp tip], sides, rings, bone, or bones: [a chain] to bend with it}: horns, tusks, tails, tentacles, hoses; with profile "blade" | "sword" | "strap" (or an outline of your own) a curved blade, a scythe, a belt, a crest, a cape; with closed:true a rim or a ring of any shape (a cone, box or hull per stretch of a curve looks segmented, with notches at the bends); torus = a ring {center, radius (ring), thickness (tube radius), facing} (rings, hooks, tyres, grommets): it lies flat in XZ until turned, so give facing: "x" = a tyre or the rim of a wheel, seen from the side; "z" = seen from the front; helix = a coil of round wire round the from->to axis {from, to, radius (coil, to the wire centre), thickness (wire radius), turns or pitch (m per turn), segments (points per turn, default 16), tubeSegments (round the wire, default 8)}: springs, coiled cables, screw threads, a spiral stair rail (stacked tori read as washers); extrude = a 2D outline (profile) given thickness (depth): plates, brackets, armour panels; revolve = a [radius, height] profile spun round the from->to axis: caps, wheels, piston glands; hull = the convex hull of points (sharp) or of spheres of radius at them (rounded): armour spanning joints. Shortcut: kind "crystal" {center (or from/to), length, radius, sides?} becomes the hull of a faceted gem/shard.' },
  center: P.point('Centre (box, sphere).'),
  size: { type: 'vec3', desc: 'Box full size [x,y,z].' },
  from: P.point('Cylinder/cone start.'),
  to: P.point('Cylinder/cone end.'),
  radius: { type: 'number', desc: 'Sphere/cylinder/cone radius; torus ring radius (centre of the tube).' },
  thickness: { type: 'number', desc: 'Torus tube radius / helix wire radius (under radius).' },
  turns: { type: 'number', desc: 'helix: how many turns from `from` to `to` (or give pitch).' },
  pitch: { type: 'number', desc: 'helix: rise per turn in metres, instead of turns (turns = length / pitch). Must exceed 2 x thickness so the coils do not touch.' },
  tipRadius: { type: 'number', default: 0, desc: 'Cone/cylinder end radius (cylinder default = radius).' },
  segments: { type: 'number', default: 16, desc: 'Round segments (low = chunky low-poly look).' },
  smooth: { type: 'bool', desc: 'Shade round instead of in flat facets (a solid is flat-shaded by default): for clouds, bubbles, blobs and cushions at low segments.' },
  tubeSegments: { type: 'number', desc: 'torus / helix: points round the tube cross-section (helix default 8) (default = segments; the ring itself gets segments x 1.5). A thin ring (a ripple, a wire hoop) stays round and cheap at 5-6.' },
  chamfer: { type: 'any', desc: 'Bevel the edges by this many metres at 45 deg: box = all 12 edges (or the edges filter); extrude = every corner of the outline, or a list with one size per profile corner (0 = sharp). The hard-surface look.' },
  round: { type: 'any', desc: 'Round the edges by this radius: box = all edges (or only those the edges filter names); extrude = every corner of the outline (convex and concave), or a list with one radius per profile corner, 0 = sharp: round:[0, 0, 0.01, 0.01] rounds only the top two corners of a 4-point outline.' },
  edges: { type: 'any', desc: "box chamfer / round: which edges, 'top' | 'bottom' | 'vertical' (the 4 along Y) or a list of them, in the box's own frame (before rotation). Default all 12. A table top rounded only on top: {kind:'box', round:0.01, edges:'top'}." },
  profile: { type: 'any', desc: 'tube: its cross-section. "blade" = one cutting edge: the path runs along its back, the edge lies one width toward front, edgeColor paints the bevel; "sword" = both edges sharp, the path down the middle; "strap" = flat, one thickness high off the path toward front; or an outline of your own [[side, front], ...] in units of radii (a third number slides that point along the path: a ragged hem), or a list of outlines, one per point of the path, all with as many points (a cape that widens; leave out radii and they are metres). extrude: [[x,y],...] outline in the solid\'s local XY plane (centre = origin; rotation turns it), extruded along local Z, centred. revolve: [[radius, height],...] measured from `from` along from->to. The outline is closed by a straight edge from the last point back to the first: start and end it on the axis (radius 0) for a solid body ([[0,0],[0.3,0],[0.1,0.8],[0,0.8]]); a profile that ends off the axis spins that closing edge into a hollow cone or sleeve.' },
  depth: { type: 'number', desc: 'extrude: thickness along local Z (m).' },
  taper: { type: 'number', desc: 'extrude: scale of the far face (0.8 = 20% smaller: a wedge / tapered plate).' },
  degrees: { type: 'number', desc: 'revolve / torus: sweep angle (default 360). A torus arc starts at +X and turns toward -Z, before rotation.' },
  radii: { type: 'array', desc: 'tube: the radius at each point of the path, a number or [side, front] for a flat one ([half the thickness, width] for a blade or strap profile); 0 for the last (or the first too: a crescent) = a sharp tip.' },
  rings: { type: 'number', desc: 'tube: rings per stretch of the path (default 2): more = a rounder curve; triangles = about 2 x sides x rings x stretches.' },
  tipColor: { type: 'color', desc: 'tube: the colour of the last part (a dark horn tip), on the same skin.' }, tipFrom: { type: 'number', desc: 'tube: how far along tipColor starts, 0..1 (default 0.7).' },
  colors: { type: 'array', desc: "tube: 2 to 12 colours from root to tip, each shading smoothly into the next: a horn ['#c9b48a','#7a6244','#1f1712'], a tooth yellow at the gum, a feather." },
  stretchy: { type: 'bool', desc: 'A soft solid on several bones that is meant to stretch (the skin at the corner of a mouth, a throat pouch): check judges it by the clips, as it does a wing, not by bending one bone to its limit.' },
  edgeColor: { type: 'color', desc: "tube with profile 'blade' or 'sword': the colour of the ground edge, on the same skin." }, sideColors: { type: 'array', desc: 'tube: a colour per side, null for its own color: side i runs from point i of the profile to the next (a striped tail, a lined cape).' },
  closed: { type: 'bool', desc: 'tube: join the last point to the first (a shield rim, a hoop, a chain link, a belt that is not round). Do not repeat the first point.' },
  bones: { type: 'array', desc: "tube: a chain of bones, root first, in place of bone: ['tail_1', 'tail_2', 'tail_3']. A bone may come twice (a strap up the front and down the back). The skin is weighted from one to the next, so the whole tube bends as one piece. Give the path the chain's joints (first head .. last tail) as its points." },
  points: { type: 'array', desc: 'tube: the path, root to tip (joint refs or [x,y,z]). hull: the points (joint refs or [x,y,z]) to wrap; with radius, spheres at them (rounded hull). A plain hull of V points is 2V - 4 triangles; radius costs 10-20 times that (a sphere of segments at every point: 8 points went from 12 to ~240 tris), so keep it for a few hero parts, with low segments, or use round on a box / extrude.' },
  along: { type: 'string', desc: "hull with sections: the axis is this bone, head to tail (and the solid rides it unless bone says otherwise). Or give from + to." },
  sections: { type: 'array', desc: "hull: rings of points across the axis (along, or from -> to), the ultra-low-poly way to write a body part: [[t, rx, rz?, power?, ox?, oz?], ...] as a loft's sections. t = fraction along the axis (may run past 0..1 to push a limb end past its joint, so a bend never opens a gap), rx / rz = half-widths to the side / to the front (rz defaults to rx), power 2 = ellipse (4+ boxy), ox / oz shift the centre. A section with radius 0 is ONE point on the axis (a crown, a muzzle tip). Each ring has `sides` points; a hull of V points is exactly 2V - 4 triangles. A limb: {kind:'hull', along:'upperLeg.L', sections:[[-0.1, 0.09], [1.1, 0.066]], sides: 6} = 20 tris. Mix in points for anything else. The hull is CONVEX: a ring narrower than the rings on both sides of it (a waist, a neck between two bulges) is swallowed and the gap filled straight (check hull-dropped says how deep); make each bulge its own hull, or use a loft." },
  sides: { type: 'any', desc: 'tube: points round it, 3..64 (default 6). hull sections: points per ring (default 6), or one number per section (a head: [6, 8, 8, 8, 1]).' },
  phase: { type: 'any', desc: 'hull sections: turn each ring by this fraction of a turn (0.5 / sides = a flat face where a vertex was), or one per section.' },
  front: { type: 'dir', desc: 'tube: which way "front" of its radii and profile points at the root (a blade\'s cutting edge); it is carried along the curve without twisting. Or a list, one per point of the path: a strap that lies flat on the body under it. hull sections: which way rz points, [x,y,z] or "z", "-x"... (default +Z, the character\'s front; +Y when the axis runs along Z, as a loft).' },
  pattern: { type: 'object', desc: 'Copies, unioned: {count, step:[dx,dy,dz]} in a row, or {count, axis:"x"|"y"|"z"|[x,y,z], center: point, degrees: 360} round an axis (bolt circles, vents, rivet rows). split:true (a row only) makes each copy its own solid name_1..name_N instead, on bone "<row>_*" -> <row>_1..<row>_N (a row of bones from add_bone pattern): parts that move one by one.' },
  facing: { type: 'dir', desc: 'torus: the way the ring faces (its axle, the line through its hole), "x" | "y" | "z" or [x,y,z], in place of rotation: a tyre faces along its hinge, a steering rim along its column, a hoop along its barrel.' },
  rotation: { type: 'vec3', desc: 'Euler XYZ degrees (about centre). A torus starts flat, facing up: [0,0,90] faces the side, [90,0,0] the front, and its y turn alone does nothing (use facing).' },
  color: P.color,
  ...matParams,
  bone: { type: 'string', desc: 'Rigidly attach to this bone (weapons, armour plates). Omit = auto-skin like flesh.' },
  pose: { type: 'string', desc: 'Author this solid as seen in a named pose (add_pose): every coordinate, and any joint ref, is where it should be when the rig stands in that pose; the build carries it back to the bind pose on `bone` (required), so in that pose it lands exactly there. Armour that closes into one shape only when folded, a cover that meets its frame when shut. With mirror:true the pose must be symmetric.' },
  mirror: P.mirror,
};

function req(state, name, what = 'bone') {
  const names = what === 'bone' ? state.bones.map((b) => b.name) : what === 'shape' ? state.shapes.map((s) => s.id) : state.solids.map((s) => s.name);
  if (!names.includes(name)) {
    const hint = closestName(name, names);
    // the other kind of body part by that name: say which op edits it
    const other = what === 'solid' && state.shapes.some((s) => s.id === name) ? `'${name}' is a flesh shape, not a solid: edit it with {op:'edit_shape', id:'${name}', set:{...}}`
      : what === 'shape' && state.solids.some((s) => s.name === name) ? `'${name}' is a solid, not a flesh shape: edit it with {op:'edit_solid', name:'${name}', set:{...}}`
      : what === 'shape' && (state.marks || []).some((m) => m.id === name) ? `'${name}' is a mark: edit_mark {id:'${name}', set:{...}} / remove_mark {id:'${name}'}` : null;
    if (other) throw new Error(`unknown ${what} '${name}': ${other}`);
    const known = names.length ? `. Known: ${names.slice(0, 40).join(', ')}` : what === 'solid' && state.shapes.length ? `: this model has no solids, its body is flesh shapes (${state.shapes.slice(0, 12).map((s) => s.id).join(', ')}${state.shapes.length > 12 ? '...' : ''}); edit those with edit_shape {id, set}` : `: this model has no ${what}s yet`;
    throw new Error(`unknown ${what} '${name}'` + (hint ? `; did you mean '${hint}'?` : known));
  }
}
function checkRef(state, ref) {
  if (ref == null || Array.isArray(ref)) return;
  if (typeof ref === 'object') return checkRef(state, ref.at);
  const m = parseRef(ref);
  if (!m) throw new Error(`bad point ref '${ref}': use [x,y,z], "bone.head", "bone.tail", "bone.mid" or "bone@0.5"`);
  req(state, m.bone);
}
export function parseRef(ref) {
  let m = /^(.+)\.(head|tail|mid)$/.exec(ref);
  if (m) return { bone: m[1], t: m[2] === 'head' ? 0 : m[2] === 'tail' ? 1 : 0.5 };
  m = /^(.+)@(-?[\d.]+)$/.exec(ref);
  if (m) return { bone: m[1], t: Number(m[2]) };
  return null;
}
// kg per cubic metre of a material by name (its own, or that of what it was made from); d = the preset when there is none
export function densityOf(state, n, d) { for (let k = 0, m = state.materials?.[n]; k < 9; k++) { if (m?.density != null) return m.density; if (MATERIAL_PRESETS[n]) return MATERIAL_PRESETS[n].density ?? 1000; if (!m?.base) break; n = m.base; m = state.materials?.[n]; } return MATERIAL_PRESETS[d].density; }
export function resolvePoint(bonesByName, ref) {
  if (ref == null) return null;
  if (Array.isArray(ref)) return ref.map(Number);
  if (typeof ref === 'object') return add(resolvePoint(bonesByName, ref.at), ref.offset || [0, 0, 0]);
  const m = parseRef(ref);
  if (!m) throw new Error(`'${ref}' is not a point ref: use [x,y,z], "${bonesByName.has(ref) ? ref : 'bone'}.head", ".tail", ".mid" or "${bonesByName.has(ref) ? ref : 'bone'}@0.5"`);
  const b = bonesByName.get(m.bone);
  if (!b) throw new Error(`unknown bone in ref '${ref}'`);
  return lerp(b.head, b.tail, m.t);
}
export function parseColor(c, fallback = '#cccccc') {
  if (c == null) c = fallback;
  if (Array.isArray(c)) return c.map(Number);
  if (COLORS[c]) c = COLORS[c];
  if (typeof c === 'string' && /^#?[0-9a-f]{3}$/i.test(c)) c = '#' + c.replace('#', '').split('').map((x) => x + x).join('');
  const m = /^#?([0-9a-f]{6})$/i.exec(c);
  if (!m) throw new Error(`bad colour '${c}'`);
  const n = parseInt(m[1], 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

// Mirror a param object across the YZ plane.
function mirrorParams(p) {
  const mp = (v) => {
    if (v == null) return v;
    if (Array.isArray(v)) return [-v[0], v[1], v[2]];
    if (typeof v === 'string') return mirrorName(v);
    if (typeof v === 'object') return { at: mp(v.at), offset: v.offset ? [-v.offset[0], v.offset[1], v.offset[2]] : undefined };
    return v;
  };
  const o = { ...p };
  for (const k of ['center', 'from', 'to', 'head', 'tail', 'by', 'translate']) if (k in o && o[k] != null) o[k] = mp(o[k]);
  for (const k of ['bone', 'parent', 'name', 'target', 'tool', 'cut', 'a', 'b', 'along']) if (typeof o[k] === 'string') o[k] = mirrorName(o[k]);
  if (o.op === 'weight_edit' && o.parts != null) o.parts = [o.parts].flat().map(mirrorName); // (its part filter)
  if (Array.isArray(o.bones)) o.bones = o.bones.map(mirrorName);
  if (o.rotation) o.rotation = [o.rotation[0], -o.rotation[1], -o.rotation[2]];
  if (Array.isArray(o.profile) && o.kind === 'extrude') o.profile = o.profile.map(([x, y]) => [-x, y]);
  if (o.kind === 'tube') mirrorTube(o, o.__own);
  if (Array.isArray(o.sections)) o.sections = o.sections.map((q) => (q.length > 4 ? [q[0], q[1], q[2], q[3], -q[4], ...(q.length > 5 ? [q[5]] : [])] : q));
  if (o.facing != null) o.facing = Array.isArray(o.facing) ? [-o.facing[0], o.facing[1], o.facing[2]] : ({ x: '-x', '-x': 'x' }[o.facing] || o.facing);
  const mf = (f) => (Array.isArray(f) ? [-f[0], f[1], f[2]] : ({ x: '-x', '-x': 'x' }[f] || f));
  if (o.front != null) o.front = o.kind === 'tube' && Array.isArray(o.front) && typeof o.front[0] !== 'number' ? o.front.map(mf) : mf(o.front); // (a tube's: maybe one per point)
  if (Array.isArray(o.points) && (o.kind === 'hull' || o.kind === 'tube')) o.points = o.points.map(mp);
  if (Array.isArray(o.via)) o.via = o.via.map(mp);
  // a ring hull's mirror keeps the .L sections and front and reflects the finished points (core/facet.js), so an
  // odd-sided ring is an exact mirror image (reflected sections would turn it the other way)
  if (o.kind === 'hull' && p.sections != null) { o.sections = p.sections; if (p.front === undefined) delete o.front; else o.front = p.front; o._mirror = !p._mirror; }
  if (o.pattern) o.pattern = { ...o.pattern, ...(o.pattern.step ? { step: [-o.pattern.step[0], o.pattern.step[1], o.pattern.step[2]] } : {}), ...(Array.isArray(o.pattern.axis) ? { axis: [o.pattern.axis[0], -o.pattern.axis[1], -o.pattern.axis[2]] } : {}), ...(o.pattern.center != null ? { center: mp(o.pattern.center) } : {}) };
  // (edit_solid passes the solid's kind as set.__kind, so a mirrored hull's points and an extrude's outline flip too)
  if (o.set) { const { __kind, ...rest } = o.set; o.set = mirrorParams(__kind ? { ...rest, kind: __kind } : rest); if (__kind && !('kind' in rest)) delete o.set.kind; delete o.set.__own; }
  if (o.id) o.id = mirrorName(o.id) !== o.id ? mirrorName(o.id) : o.id.endsWith('~m') ? o.id.slice(0, -2) : o.id + '~m';
  return o;
}
// every part name a build makes from the doc (before merging): solids, flesh groups, marks
function partNames(state) {
  const out = new Set(state.solids.map((s) => s.name));
  for (const s of state.shapes) if ((s.mode || 'add') !== 'subtract' && !s.paint) out.add(s.group || 'body');
  // settings.style 'faceted': each flesh shape is a part of its own, named by its id (core/facet.js; '<id>_hull' when the
  // id is a bone's name, '<id>/<bone>' for each piece of a shape cut per bone: patterns reach those)
  if (state.settings.style === 'faceted') for (const s of state.shapes) if ((s.mode || 'add') === 'add') { out.add(s.id); out.add(`${s.id}_hull`); }
  for (const m of state.marks || []) out.add(`mark_${m.id}`);
  return out;
}
// a torus says which way it faces; the state keeps the rotation that does it
function ringTurn(p, name) {
  if (p.rotation != null) throw new Error(`torus ${name}: facing or rotation, not both`);
  const AX = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1], '-x': [1, 0, 0], '-y': [0, 1, 0], '-z': [0, 0, 1] }, f = p.facing, v = typeof f === 'string' ? AX[f] : f;
  if (!Array.isArray(v) || v.length !== 3 || !v.every(Number.isFinite) || !v.some((q) => q !== 0)) throw new Error(`torus ${name}: facing is "x", "y", "z" or [x,y,z], got ${JSON.stringify(f)}`);
  return ringRotation(v);
}
// edit_solid mirror: tell mirrorParams the solid's kind (set.__kind), so set.points / set.profile flip with x
const withSolidKind = (fn) => (state, p) => {
  const prim = p.mirror && p.set ? state.solids.find((x) => x.name === p.name)?.csg?.prim : null, kind = prim?.kind;
  return fn(state, kind ? { ...p, set: { ...p.set, __kind: kind, ...(kind === 'tube' ? { __own: { profile: prim.profile } } : {}) } } : p);
};
function withMirror(fn) {
  return (state, p) => {
    if (!p.mirror) return fn(state, p);
    const mp = mirrorParams(p);
    // A sided id (eye.L -> eye.R) names a different object, so it always counts; an unsided id (auto 'sphere_3')
    // does not, so a shape on the centre line is not duplicated. An unsided id whose mirrored twin (<id>~m, made by an
    // earlier mirror:true) exists is sided too: remove_shape / edit_shape {id:'eyeball', mirror:true} reach eyeball~m.
    const twin = typeof p.id === 'string' && mirrorName(p.id) === p.id && [...(state.shapes || []), ...(state.marks || [])].some((s) => s.id === mp.id);
    const sidedId = typeof p.id === 'string' && (mirrorName(p.id) !== p.id || twin);
    const key = (o) => JSON.stringify({ ...o, id: sidedId ? o.id : undefined, mirror: undefined });
    // a mirrored copy of a named thing (a solid, a bone) needs a name of its own: an unsided name would name both
    if (key(mp) !== key(p) && typeof p.name === 'string' && mp.name === p.name && /^add_(solid|bone|chain|text|shell)$/.test(p.op || ''))
      throw new Error(`mirror:true makes a mirrored second copy, which needs a name of its own: '${p.name}' has no side. Name it '${p.name}.L' (the copy is '${p.name}.R'), or leave mirror out and add each side by name`);
    const r = fn(state, p);
    if (key(mp) === key(p)) return { ...(r || {}), mirrored: false, note: 'centred: mirrors onto itself, applied once' }; // spine, nose
    const r2 = fn(state, mp);
    // Report BOTH sides so the caller can see the .R copy exists.
    if (r?.id && r2?.id) return { id: r.id, mirrorId: r2.id };
    if (r?.ids && r2?.ids) return { ids: [...r.ids, ...r2.ids] };
    return { ...(r || {}), mirrored: true, ...(r2 ? { mirror: r2 } : {}) };
  };
}
// a mark's mirrored twin (remove_mark / edit_mark mirror): wingbar.L <-> wingbar.R, or band <-> band~m; null if none
const markTwin = (state, id) => {
  const m = mirrorName(id), t = m !== id ? m : id.endsWith('~m') ? id.slice(0, -2) : `${id}~m`;
  return (state.marks || []).some((x) => x.id === t) ? t : null;
};
// glob ids for remove_shape / remove_solid: 'flesh:*', 'eye*', 'tooth_?'
const isGlob = (s) => typeof s === 'string' && /[*?]/.test(s);
const globRe = (g) => new RegExp('^' + g.split('').map((ch) => (ch === '*' ? '.*' : ch === '?' ? '.' : ch.replace(/[.+^${}()|[\]\\/]/g, '\\$&'))).join('') + '$');
// the primitives of a solid's CSG tree, and moving them all (edit_solid translate, copy_solid)
export const primsOf = (csg) => { const out = []; const walk = (n) => { if (n.prim) out.push(n.prim); else for (const c of Object.values(n)[0]) walk(c); }; walk(csg); return out; };
export function shiftPrims(prims, d) {
  const r6 = (x) => Math.round(x * 1e6) / 1e6;
  const shift = (pt) => (pt == null ? pt : Array.isArray(pt) ? pt.map((x, i) => r6(x + d[i]))
    : typeof pt === 'string' ? { at: pt, offset: [...d] } : { at: pt.at, offset: (pt.offset || [0, 0, 0]).map((x, i) => r6(x + d[i])) });
  for (const q of prims) {
    // a ring hull along a bone: its axis becomes the bone's ends plus the offset (still following the bone)
    if (q.along != null) { q.from = `${q.along}.head`; q.to = `${q.along}.tail`; delete q.along; }
    for (const k of ['center', 'from', 'to']) if (q[k] != null) q[k] = shift(q[k]);
    if (Array.isArray(q.points)) q.points = q.points.map(shift); // hull
    if (q.pattern?.center != null) q.pattern = { ...q.pattern, center: shift(q.pattern.center) }; // radial pattern
  }
}
const autoSolid = (state, prefix) => {
  let n = 1;
  while (state.solids.some((s) => s.name === `${prefix}_${n}`)) n++;
  return `${prefix}_${n}`;
};
// chamfer / round: a number > 0; on an extrude also a list, one per profile corner (>= 0); box edges filter (RF-149)
const BOX_EDGES = ['top', 'bottom', 'vertical'];
function checkBevel(q) {
  for (const k of ['chamfer', 'round']) {
    const v = q[k];
    if (v == null) continue;
    if (Array.isArray(v)) {
      if (q.kind !== 'extrude') throw new Error(`${q.kind}.${k}: a list (one per corner) is for extrude outlines; give a number${q.kind === 'box' ? " (and edges:'top' | 'bottom' | 'vertical' to pick edges)" : ''}`);
      if (!Array.isArray(q.profile) || v.length !== q.profile.length || v.some((x) => typeof x !== 'number' || !(x >= 0)) || !v.some((x) => x > 0)) throw new Error(`extrude.${k}: one number >= 0 per profile corner (${Array.isArray(q.profile) ? q.profile.length : '?'} corners), 0 = sharp, at least one > 0 (got ${JSON.stringify(v)})`);
    } else if (typeof v !== 'number') throw new Error(`${q.kind}.${k}: metres (a number)${q.kind === 'extrude' ? ', or a list with one per profile corner' : ''}, got ${JSON.stringify(v)}`);
  }
  if (q.edges != null) {
    const list = [].concat(q.edges);
    if (q.kind !== 'box') throw new Error(`edges is for box solids (an extrude takes chamfer / round as a list, one per profile corner)`);
    if (!list.length || list.some((e) => !BOX_EDGES.includes(e))) throw new Error(`box.edges: 'top', 'bottom', 'vertical' or a list of them (got ${JSON.stringify(q.edges)})`);
    if (!q.chamfer && !q.round) throw new Error('box.edges picks which edges chamfer / round bevel: give chamfer or round too');
  }
}
// helix: a coil round from -> to; the coils must not touch
function checkHelix(q, state = null) {
  if (q.kind !== 'helix') { if (q.turns != null || q.pitch != null) throw new Error(`turns / pitch are for helix solids (a ${q.kind} has no coil)`); return; }
  if ((q.turns == null) === (q.pitch == null)) throw new Error('helix: give turns (how many from from to to) or pitch (rise per turn, m), one of them');
  if (q.turns != null && !(q.turns > 0 && q.turns <= 200)) throw new Error('helix.turns: more than 0, at most 200');
  if (q.pitch != null && !(q.pitch > 0)) throw new Error('helix.pitch: metres per turn, > 0');
  if (!(q.thickness > 0 && q.thickness < q.radius)) throw new Error(`helix: thickness (wire radius) must be > 0 and under radius (${q.radius})`);
  if (q.degrees != null) throw new Error('helix: give turns, not degrees');
  let len = null;
  try { if (state) { const m = new Map(state.bones.map((b) => [b.name, b])); len = dist(resolvePoint(m, q.from), resolvePoint(m, q.to)); } } catch { /* a ref the add_solid check reports */ }
  const pitch = q.pitch ?? (len != null ? len / q.turns : null);
  if (pitch != null && !(pitch > q.thickness * 2.05)) throw new Error(`helix: the pitch (${+pitch.toPrecision(3)} m per turn) must be more than 2 x thickness (${2 * q.thickness} m) or the coils run into each other: fewer turns, a longer axis or a thinner wire`);
}
function checkTextPrim(q) {
  checkText(q.text);
  if (!(q.height > 0)) throw new Error('text: height must be > 0');
  if (!(q.depth > 0)) throw new Error('text: depth must be > 0');
  if (q.weight != null && !(q.weight >= 0.05 && q.weight <= 0.4)) throw new Error('text: weight between 0.05 and 0.4 (a share of the height)');
  if (q.spacing != null && !(q.spacing >= 0)) throw new Error('text: spacing >= 0');
  if (q.align != null && !['center', 'left', 'right'].includes(q.align)) throw new Error('text: align is center, left or right');
  if (q.chamfer != null && q.chamfer !== false) throw new Error('text: chamfer false (square-cornered strokes, about a third fewer triangles) or leave it out (chamfered corners)');
  if (q.facing != null && !(typeof q.facing === 'string' ? ['x', 'y', 'z', '-x', '-y', '-z'].includes(q.facing) : Array.isArray(q.facing) && q.facing.length === 3 && q.facing.some((v) => v !== 0))) throw new Error('text: facing is [x,y,z] or an axis "x".."-z"');
}
const autoId = (state, prefix) => {
  state.counters[prefix] = (state.counters[prefix] || 0) + 1;
  let id = `${prefix}_${state.counters[prefix]}`;
  while (state.shapes.some((s) => s.id === id)) id = `${prefix}_${++state.counters[prefix]}`;
  return id;
};

// ---------- ops ----------
// a switchable light's colour while it is off
const darkOf = (color) => `#${parseColor(color, '#9aa0a6').map((v) => Math.round(v * 255 * 0.4).toString(16).padStart(2, '0')).join('')}`;

export const OPS = {
  new_skeleton: {
    group: 'skeleton',
    summary: 'Start from a skeleton template (replaces all bones). Do this first.',
    params: {
      template: { type: 'enum', enum: Object.keys(TEMPLATES), required: true, desc: Object.entries(TEMPLATES).map(([k, t]) => `${k}: ${t.summary}`).join(' | ') },
      params: { type: 'object', default: {}, desc: 'Template params. ' + Object.entries(TEMPLATES).map(([n, t]) => `${n}: ` + Object.entries(t.params).map(([k, v]) => `${k}${v.default != null ? `=${v.default}` : ''} (${v.desc})`).join('; ')).join(' || ') },
      flesh: { type: 'bool', default: false, desc: 'Also add a starter body: shapes sized to the skeleton with colours, materials and eyes, ready to edit (shape ids flesh:<bone>, body, head, eye.L...). Tiny parts (antennae, feeders) get their own finer-detail group so they do not break up.' },
      ik: { type: 'bool', default: false, desc: 'Also make every leg an IK chain with a world target at its foot (add_ik), so gait_clip {pattern} walks it right away (crab: wave or tripod; dog: trot).' },
      springs: { type: 'bool', default: false, desc: 'Also add secondary motion where it suits the template (add_spring): antennae, eyestalks, tails, tentacle tips, fins, wing tips.' },
      clips: { type: 'bool', desc: 'body 2 only: false = the body without its planted idle / walk (trot) clips.' },
      smooth: { type: 'bool', desc: "Necks and tails of the starter body (flesh) or species bird mesh as ONE smooth curve each instead of a string of balls (sets settings.smoothChains; shape ids stay the same). The tools write true on a new_skeleton you add; an op without it builds as before. false = one capsule per bone (a segmented scorpion tail)." },
      body: { type: 'number', desc: 'humanoid / quadruped with flesh: which starter body. 2 = lofted torso and limbs, a face, hands or paws, flat feet, plus planted idle / walk (quadruped: trot) clips; 1 = the old plain shapes. New docs made through the MCP tool get 2.' },
      neckTaper: { type: 'bool', desc: "quadruped with flesh, body 2: the neck loft ends in a small tapered cap that sits inside the head. Without it the neck ends in a flat cap about as wide as the head, whose top corner pokes out behind the head as a sharp horn (worse when you move the neck steeper or shrink the head). The tools write true on a new quadruped starter; an op without it builds as before." },
      species: { type: 'object', desc: "template 'bird' only: a species card -> a COMPLETE bird (skeleton, body, bill, eye, folded wings with an independently sized open wing, tail or tail fan, legs and feet, plumage marks, idle / gait / fly / peck clips with exact foot plants, a mech_audit, and a contract with its moves). {name, D (display length, m), kind: songbird|big|waterfowl|wader|raptor, body, head, neck, bill, eye, tail, wing: {openSpan}, legs, crest, colors, marks: [...], clips: {gait: {kind: hop|walk|run|waddle}, fly: {style: bound|steady|soar|hover}}}; everything but name and D has defaults per kind. guide {topic:'kit'} documents the card (kit/bird.mjs). params / flesh / ik / springs are ignored with it." },
    },
    example: { op: 'new_skeleton', template: 'arthropod', params: { style: 'crab' }, flesh: true, ik: true },
    apply(state, p) {
      // (a later settings {smoothChains} wins; a species card that asks for neck curve:false keeps its pieces)
      if (p.smooth === true && p.species?.neck?.curve !== false) state.settings.smoothChains ??= true;
      if (p.smooth === false) state.settings.smoothChains = false;
      // a species card: the bird kit (kit/bird.mjs) writes the whole bird as ordinary ops, expanded here at replay,
      // so the doc stays one op and every kit fix reaches every bird that is rebuilt
      if (p.species != null) {
        if (p.template !== 'bird') throw new Error(`new_skeleton.species is for template 'bird' (got '${p.template}')`);
        let made;
        try { made = birdOps(p.species); } catch (e) { throw new Error(`species card: ${e.message}`); }
        for (const o of made.ops) { const q = validate(o.op, o); OPS[o.op].apply(state, q); }
        if (made.moves?.length) OPS.contract.apply(state, { op: 'contract', class: 'bird', bones: { runtime: state.bones.some((b) => b.name === 'muzzle') ? ['muzzle'] : [] }, moves: made.moves.map((m) => ({ ...m })), ground: { tol: 0.01, clips: Object.fromEntries(made.moves.filter((m) => /fly|hover|soar|flap|glide/.test(m.kind)).map((m) => [m.clip, { min: 0.05 }])) }, ...(made.facts ? { facts: made.facts } : {}) });
        return { bird: p.species.name || null, ops: made.ops.length, bones: state.bones.length, shapes: state.shapes.length, clips: state.clips.map((c) => c.name), ...(made.moves?.length ? { moves: made.moves } : {}), ...(made.facts?.warnings?.length ? { warn: made.facts.warnings } : {}) };
      }
      for (const k of Object.keys(p.params || {})) if (!(k in TEMPLATES[p.template].params)) {
        const hint = closestName(k, Object.keys(TEMPLATES[p.template].params));
        throw new Error(`unknown ${p.template} param '${k}'${hint ? `; did you mean '${hint}'?` : ''}. Valid: ${Object.keys(TEMPLATES[p.template].params).join(', ')}`);
      }
      // body 2 stands on human hips (the template's default joints sit 0.32 m apart on a 1.8 m figure)
      const own = p.body >= 2 && p.flesh && p.template === 'humanoid' && p.params?.hipWidth == null ? { ...(p.params || {}), hipWidth: 0.66 } : p.params;
      const { bones, meta, p: tp } = buildTemplateFull(p.template, own);
      state.bones = bones;
      state.template = p.template;
      const out = { bones: bones.length };
      if (p.flesh) {
        const { shapes, settings, clips } = starterFlesh(p.template, bones, meta, tp, p.body ?? 1, { neckTaper: p.neckTaper });
        const ids = new Set(shapes.map((s) => s.id));
        state.shapes = [...state.shapes.filter((s) => !ids.has(s.id)), ...shapes];
        if (settings.groupDetail) state.settings.groupDetail = { ...(state.settings.groupDetail || {}), ...settings.groupDetail };
        out.shapes = shapes.length;
        if (settings.groupDetail) out.groupDetail = settings.groupDetail;
        if (clips) { // body 2
          // the body's own budgets, unless the doc has set its own
          if (settings.maxTris && state.settings.maxTris === 12000) state.settings.maxTris = settings.maxTris;
          if (settings.groupTris) state.settings.groupTris = { ...settings.groupTris, ...(state.settings.groupTris || {}) };
          if (settings.paintEdges) state.settings.paintEdges ??= true;
          if (p.smooth !== false) state.settings.smoothChains ??= true;
          if (p.clips !== false) {
            state.clips = [...state.clips.filter((c) => !clips.includes(c.name)), ...clips.map((kind) => ({ name: kind, procedural: kind, speed: 1, amount: 1, loop: true, planted: true }))];
            out.clips = clips;
          }
        }
      }
      // humanoid fingers:true: the template's straight finger stubs become anatomical hands (core/hands.js), fleshed
      // when the starter body is on; hand_clip animates them
      if (p.template === 'humanoid' && tp.fingers) {
        state.hands = [];
        const r = HAND_OPS.add_hand.apply(state, { name: 'hand.L', mirror: true, curl: 10, spread: 1, flesh: !!p.flesh, color: 'skin', material: 'skin', nails: '#f6dcd2' });
        out.hands = [r.hand, r.mirror];
      }
      if (p.ik) {
        const legs = templateLegs(p.template, meta);
        if (!legs.length) throw new Error(`${p.template} has no legs to make IK chains for (ik:true): use add_ik on the bones you want`);
        out.ik = legs.flatMap((l) => { MECH_OPS.add_ik.apply(state, { name: l.name, chain: l.chain, ...(l.tip ? { tip: l.tip } : {}), mirror: true }); return [l.name, mirrorName(l.name)]; });
      }
      if (p.springs) {
        const sp = templateSprings(p.template, state.bones);
        out.springs = sp.flatMap((s) => SPRING_OPS.add_spring.apply(state, { stiffness: 0.5, damping: 0.3, gravity: 0, limit: 70, ...s }).springs);
      }
      return out;
    },
  },
  add_bone: {
    group: 'skeleton',
    summary: 'Add one bone (ears, wings, jaw, ponytail, weapon socket...); pattern {count, step} adds a row of them, one per moving part (flippers, keys, oars).',
    params: {
      name: { type: 'string', required: true, desc: 'Unique name. Use .L/.R suffixes for sided bones.' },
      parent: { type: 'string', desc: "Parent bone (omit = a root-level bone, which moves with every clip's root keys and a procedural clip's hips bob, as the hips do; for a bone that stays put in the world while the body moves - a puddle, a dropped pile, a target - parent it to a world control: add_control {name:'spot', at}, then add_bone {parent:'spot'})." },
      head: P.point('Start joint.'), tail: P.point('End joint.'),
      role: { type: 'string', desc: 'What the bone is, for check\'s realistic bend angles: leg_root, leg_mid, leg_tip, antenna, eyestalk, feeder, mandible, claw, pincer, wing_1..3, fin, tentacle, tail, spine, neck, head, jaw, body... (default: guessed from the name).' },
      mirror: P.mirror,
      deform: { type: 'bool', desc: "false = flesh never takes skin weight from this bone by being near it (only a shape that names it with bone/bones does): for a bone that only carries solids (an axle, a crest, a hat, a sign) or an effect, so moving it does not stretch the skin next to it. Default true. For a bone that already exists: weight_edit {bone, mode:'release'}." },
      rest: { type: 'enum', enum: ['hidden', 'shown'], desc: "'hidden' = a leaf bone for a hand-made effect (a muzzle flash, stink ribbons, a fly, a parked bolt): its parts vanish at bind and in every clip that does not key its scale. Show it with add_clip scales:{bone:[[t,0],[t,1]]} or a beat_clip scale. Clash and overlap tests leave it alone. (add_clip visible:{<solid>:[[t,false],[t,true]]} makes such a bone for you.) (Gesture effects do this with their own rest param.)" },
      pattern: { type: 'object', desc: "A row of identical bones, one per moving part (flippers, keys, louvres, oars, legs of a millipede): {count, step:[dx,dy,dz]} makes <name>_1..<name>_N (a side suffix stays at the end: flip.L -> flip_1.L), each head/tail shifted by step from the one before, all on the same parent. Give each its part with add_solid pattern {count, step, split:true} and bone '<name>_*'; animate the row with beat_clip {bones:'<name>_*', stagger:seconds, ...}." },
    },
    example: { op: 'add_bone', name: 'ear.L', parent: 'head', head: 'head@0.7', tail: { at: 'head@0.9', offset: [0.12, 0.05, -0.02] }, mirror: true },
    apply: withMirror((state, p) => {
      if (p.pattern != null) { // a row: name_1..name_N, each shifted by step
        const q = p.pattern;
        if (!q || typeof q !== 'object' || !(Number.isInteger(q.count) && q.count >= 1 && q.count <= 200)) throw new Error('add_bone.pattern: {count (an integer 1..200), step:[dx,dy,dz]}');
        if (!(Array.isArray(q.step) && q.step.length === 3 && q.step.every(Number.isFinite))) throw new Error('add_bone.pattern.step: [dx,dy,dz] metres from one bone to the next');
        const m = /^(.*?)(\.[LR])?$/.exec(p.name), m0 = new Map(state.bones.map((b) => [b.name, b]));
        if (p.head == null || p.tail == null) throw new Error('add_bone needs head and tail');
        checkRef(state, p.head); checkRef(state, p.tail);
        const h0 = resolvePoint(m0, p.head), t0 = resolvePoint(m0, p.tail), names = [];
        for (let i = 0; i < q.count; i++) {
          const d = q.step.map((x) => x * i), name = `${m[1]}_${i + 1}${m[2] || ''}`;
          OPS.add_bone.apply(state, { ...p, name, pattern: undefined, mirror: false, head: add(h0, d), tail: add(t0, d) });
          names.push(name);
        }
        return { bones: names };
      }
      if (state.bones.some((b) => b.name === p.name)) throw new Error(`bone '${p.name}' already exists`);
      if (p.parent) req(state, p.parent);
      if (p.head == null || p.tail == null) throw new Error('add_bone needs head and tail');
      const m = new Map(state.bones.map((b) => [b.name, b]));
      checkRef(state, p.head); checkRef(state, p.tail);
      state.bones.push({ name: p.name, parent: p.parent || null, head: resolvePoint(m, p.head), tail: resolvePoint(m, p.tail), ...(p.role ? { role: p.role } : {}), ...(p.rest === 'hidden' ? { hideAtRest: true } : {}), ...(p.deform === false ? { noSkin: true } : {}) });
      // (a hidden effect bone with no parent is usually meant to stay where it was dropped; it rides the root instead)
      if (!p.parent && p.rest === 'hidden' && state.bones.some((b) => b.name !== p.name && !b.parent && !b.control && !b.fx)) return { note: `'${p.name}' has no parent, so it moves with every clip's root keys and hips bob like the other root-level bones; to keep it where it was dropped, parent it to a world control: add_control {name:'${p.name}_spot', at} first, then add_bone with parent:'${p.name}_spot'` };
    }),
  },
  add_chain: {
    group: 'skeleton',
    summary: 'Add a chain of N bones from a point to a point (tails, tentacles, ponytails, antennae). Names are name_1..name_N.',
    params: {
      name: { type: 'string', required: true, desc: 'Base name, e.g. "tail" or "tentacle.L".' },
      parent: { type: 'string', desc: 'Parent of the first bone.' },
      from: P.point('Chain start.'), to: P.point('Chain end.'),
      count: { type: 'number', default: 4, desc: 'Number of bones.' },
      droop: { type: 'number', default: 0, desc: 'Sag in metres at the chain middle (negative Y curve).' },
      mirror: P.mirror,
    },
    example: { op: 'add_chain', name: 'tail', parent: 'hips', from: 'hips.head', to: [0, 0.3, -0.9], count: 5, droop: 0.1 },
    apply: withMirror((state, p) => {
      if (p.parent) req(state, p.parent);
      checkRef(state, p.from); checkRef(state, p.to);
      const m = new Map(state.bones.map((b) => [b.name, b]));
      const a = resolvePoint(m, p.from), b = resolvePoint(m, p.to);
      const n = Math.max(1, Math.round(p.count));
      const pt = (t) => { const q = lerp(a, b, t); q[1] -= p.droop * 4 * t * (1 - t); return q; };
      const base = p.name.replace(/(\.[LR])$/, ''), suf = (p.name.match(/(\.[LR])$/) || ['', ''])[1];
      let parent = p.parent || null;
      for (let i = 1; i <= n; i++) {
        const name = `${base}_${i}${suf}`;
        if (state.bones.some((x) => x.name === name)) throw new Error(`bone '${name}' already exists`);
        state.bones.push({ name, parent, head: pt((i - 1) / n), tail: pt(i / n) });
        parent = name;
      }
    }),
  },
  move_joint: {
    group: 'skeleton',
    summary: "Move a bone end. Only a joint shared with the moved end follows it (a child whose head sat on the moved tail, or the parent's tail under a moved head); the rest of the children stay where they are. subtree:true moves the bone and everything below it (hips with legs, an arm with its hand). Flesh attached by joint refs re-flows automatically.",
    params: {
      bone: { type: 'string', required: true, desc: 'Bone name.' },
      end: { type: 'enum', enum: ['head', 'tail', 'both'], default: 'tail', desc: "Which end (both = translate this one bone; its children's heads follow only if they sat on its tail, their own tails and grandchildren stay: use subtree:true to carry them)." },
      to: P.point('Absolute target.'), by: { type: 'vec3', desc: 'Relative offset [dx,dy,dz] instead of to.' },
      head: P.point('New head position, as add_bone takes it (instead of end + to / by).'), tail: P.point('New tail position, as add_bone takes it.'),
      subtree: { type: 'bool', desc: "true = translate the bone AND all its descendants as one: by [dx,dy,dz], or to = where the chosen end lands (end: tail by default; 'head' or 'both' = the head). The whole limb or body moves, nothing stretches; the parent's tail stays." },
      mirror: P.mirror,
    },
    example: { op: 'move_joint', bone: 'lowerArm.L', end: 'tail', by: [0, -0.05, 0], mirror: true },
    apply: withMirror((state, p) => {
      req(state, p.bone);
      const m = new Map(state.bones.map((b) => [b.name, b]));
      const b = m.get(p.bone);
      if (p.subtree) { // the bone and everything below it travel as one
        if (p.head != null || p.tail != null) throw new Error("move_joint subtree: give by:[dx,dy,dz] (or to, a point for the head; with end:'tail' for the tail), not head / tail");
        if ((p.to == null) === (p.by == null)) throw new Error('move_joint subtree: give by:[dx,dy,dz] or to (one of them)');
        const at = p.by != null ? null : resolvePoint(m, p.to), from = b[p.end === 'tail' ? 'tail' : 'head'], d = p.by != null ? p.by : at.map((x, i) => x - from[i]);
        const moved = new Set([b.name]);
        for (let grew = true; grew;) { grew = false; for (const o of state.bones) if (!moved.has(o.name) && moved.has(o.parent)) { moved.add(o.name); grew = true; } }
        for (const o of state.bones) if (moved.has(o.name)) { o.head = add(o.head, d); o.tail = add(o.tail, d); }
        return { moved: moved.size, by: d.map((x) => Math.round(x * 1e5) / 1e5) };
      }
      const named = ['head', 'tail'].filter((e) => p[e] != null);
      if (named.length && (p.to != null || p.by != null)) throw new Error('move_joint: give head / tail (new positions, as add_bone takes them) or end with to / by, not both');
      const ends = named.length ? named : p.end === 'both' ? ['head', 'tail'] : [p.end];
      const whole = !named.length && p.end === 'both'; // the bone travels as one, so what it hangs from is left alone
      const targets = Object.fromEntries(named.map((e) => [e, resolvePoint(m, p[e])]));
      for (const e of ends) {
        const old = [...b[e]];
        const nu = named.length ? [...targets[e]] : p.to != null && p.end !== 'both' ? resolvePoint(m, p.to) : add(old, p.by || [0, 0, 0]);
        b[e] = nu;
        // connected neighbours share the joint
        for (const o of state.bones) {
          if (o === b) continue;
          if (e === 'tail' && o.parent === b.name && dist(o.head, old) < 1e-4) o.head = [...nu];
          if (e === 'head' && b.parent === o.name && dist(o.tail, old) < 1e-4 && !whole) o.tail = [...nu];
        }
      }
    }),
  },
  remove_bone: {
    group: 'skeleton',
    summary: 'Remove a bone; its children are re-parented to its parent.',
    params: { name: { type: 'string', required: true, desc: 'Bone name.' }, mirror: P.mirror },
    apply: withMirror((state, p) => {
      req(state, p.name);
      const b = state.bones.find((x) => x.name === p.name);
      for (const o of state.bones) if (o.parent === p.name) o.parent = b.parent;
      state.bones = state.bones.filter((x) => x !== b);
    }),
  },

  add_shell: {
    group: 'flesh',
    summary: 'Turn everything added to a group SO FAR into a hollow skin (a garment): a coat body + sleeves become cloth of this thickness, inward from the surface you modelled. Shapes added AFTER it cut real openings (mode subtract: a box across the hem, a cylinder past each cuff, the neck) or sit on top (fur collar, buttons). Give the group a groupDetail of about half the thickness.',
    params: {
      group: { type: 'string', default: 'body', desc: 'The mesh group to hollow.' },
      thickness: { type: 'number', required: true, desc: 'Wall thickness in metres (cloth 0.006-0.012 at game scale; under ~2 voxels it breaks up).' },
      lining: { type: 'color', desc: 'Colour of the inside surface (a coat lining seen at the hem and cuffs).' },
      liningMaterial: { type: 'string', desc: 'Material of the inside surface (default the outside\'s).' },
      id: { type: 'string', desc: 'Id (default shell:<group>), for edit_shape / remove_shape.' },
      even: { type: 'bool', desc: 'Measure the wall along the surface normal, so it is `thickness` everywhere: without it a loft that tapers fast (a pod, a nose cone, a sleeve closing to a cuff) gets a far thinner wall at its ends, which opens into holes. Written for you on new ops.' },
    },
    example: { op: 'add_shell', group: 'coat', thickness: 0.009, lining: '#b9a37a', liningMaterial: 'cloth' },
    apply(state, p) {
      if (!(p.thickness > 0)) throw new Error('add_shell.thickness must be > 0');
      if (!state.shapes.some((s) => (s.group || 'body') === p.group && (s.mode || 'add') === 'add')) throw new Error(`add_shell: group '${p.group}' has no shapes yet to hollow (add the garment's shapes first; groups: ${[...new Set(state.shapes.map((s) => s.group || 'body'))].join(', ') || 'none'})`);
      const id = p.id || `shell:${p.group}`;
      if (state.shapes.some((s) => s.id === id)) throw new Error(`shape id '${id}' already exists (one shell per group; remove_shape it first)`);
      if (p.lining != null) parseColor(p.lining);
      if (p.liningMaterial != null) checkMaterialFields(state, { material: p.liningMaterial }, parseColor);
      state.shapes.push({ id, mode: 'shell', group: p.group, thickness: p.thickness, ...(p.lining != null ? { lining: p.lining } : {}), ...(p.liningMaterial ? { liningMaterial: p.liningMaterial } : {}), ...(p.even ? { even: true } : {}) });
      return { id };
    },
  },
  add_shape: {
    group: 'flesh',
    summary: 'Add an SDF shape. Shapes in a group smooth-blend into ONE watertight mesh. Use joint refs so the body follows the skeleton.',
    params: shapeParams,
    example: { op: 'add_shape', kind: 'ellipsoid', center: 'chest.mid', radii: [0.16, 0.2, 0.11], blend: 0.06, color: 'cloth', bone: 'chest' },
    apply: withMirror((state, p) => {
      for (const k of ['center', 'from', 'to']) if (p[k] != null) checkRef(state, p[k]);
      checkVia(state, p);
      if (p.bone) req(state, p.bone);
      const need = { sphere: ['center', 'radius'], ellipsoid: ['center', 'radii'], capsule: ['from', 'to', 'radius'], cone: ['from', 'to', 'radius'], box: ['center', 'size'], cylinder: ['from', 'to', 'radius'], torus: ['center', 'radius', 'thickness'], loft: ['from', 'to', 'sections'] }[p.kind];
      for (const k of need) if (p[k] == null) throw new Error(`${p.kind} needs '${k}' (needs: ${need.join(', ')})`);
      checkShapeExtras(p); checkIris(p, parseColor);
      for (const b of p.bones || []) req(state, b);
      if (p.bones && p.bone) throw new Error('give bone (one owner) or bones (several candidates), not both');
      parseColor(p.color);
      checkMaterialFields(state, p, parseColor);
      if (p.rigid && !p.bone) throw new Error('rigid shapes need bone (the bone the part moves with)');
      if (p.mesh === 'solid' && (p.kind !== 'loft' || !p.rigid)) throw new Error(`mesh:'solid' is for rigid lofts (kind 'loft', rigid:true, bone); this is a ${p.rigid ? '' : 'non-rigid '}${p.kind}. For other exact shapes use add_solid`);
      if (p.mesh === 'solid' && p.via?.length) throw new Error(MESH_VIA);
      for (const k of ['segments', 'rings']) if (p[k] != null && !(p[k] >= (k === 'segments' ? 4 : 1) && p[k] <= 64)) throw new Error(`${k}: ${k === 'segments' ? 4 : 1} to 64`);
      const id = p.id || autoId(state, p.kind);
      if (state.shapes.some((s) => s.id === id)) throw new Error(`shape id '${id}' already exists`);
      const s = { ...p, id }; delete s.mirror; delete s.op;
      if (!s.rigid) delete s.rigid;
      s.group = p.group || (p.rigid ? `rigid_${p.bone}` : 'body');
      state.shapes.push(s);
      return { id };
    }),
  },
  flesh_bone: {
    group: 'flesh',
    summary: 'Wrap bone(s) in tapered capsules (fast way to block out limbs, neck, tail, fingers). Owned by that bone for skinning.',
    params: {
      bones: { type: 'strings', required: true, desc: 'Bone names (string or list).' },
      radius: { type: 'radius', required: true, desc: 'Radius, or [r_head, r_tail] taper.' },
      extend: { type: 'vec3', desc: '[start, end, 0]: extend past the joints as a fraction of bone length (e.g. [0.1, 0.1, 0]).' },
      blend: { type: 'number', default: 0.03, desc: 'Smooth-blend radius.' },
      rigid: { type: 'bool', desc: 'Mechanical: each bone capsule is its own rigid part ("rigid_<bone>" group) that moves 100% with that bone.' },
      color: P.color, ...matParams, group: shapeParams.group, mirror: P.mirror,
    },
    example: { op: 'flesh_bone', bones: ['upperArm.L', 'lowerArm.L'], radius: [0.05, 0.04], color: 'skin', mirror: true },
    apply: withMirror((state, p) => {
      checkMaterialFields(state, p, parseColor);
      const mat = Object.fromEntries(MATERIAL_FIELDS.filter((k) => p[k] != null).map((k) => [k, p[k]]));
      const ids = [];
      for (const bn of p.bones) {
        req(state, bn);
        const ex = p.extend || [0, 0, 0];
        const id = `flesh:${bn}`;
        state.shapes = state.shapes.filter((s) => s.id !== id);
        state.shapes.push({ id, kind: 'capsule', from: `${bn}@${-ex[0]}`, to: `${bn}@${1 + ex[1]}`, radius: p.radius, blend: p.blend, color: p.color, ...mat, bone: bn, group: p.group || (p.rigid ? `rigid_${bn}` : 'body'), mode: 'add', ...(p.rigid ? { rigid: true } : {}) });
        ids.push(id);
      }
      return { ids };
    }),
  },
  edit_shape: {
    group: 'flesh',
    summary: 'Change fields of an existing shape (pass id + only the fields to change; null deletes a field).',
    params: { id: { type: 'string', required: true, desc: 'Shape id.' }, set: { type: 'object', required: true, desc: 'Fields to change, same names as add_shape.' }, mirror: P.mirror },
    example: { op: 'edit_shape', id: 'belly', set: { radii: [0.2, 0.18, 0.16] } },
    apply: withMirror((state, p) => {
      req(state, p.id, 'shape');
      const s = state.shapes.find((x) => x.id === p.id);
      if (s.guide) throw new Error(`edit_shape: '${p.id}' belongs to add_person's body, which is not made of shapes. Run add_person again with other params (features, shape, weight, skin, hair...), or add your own shapes and solids on its bones.`);
      const set = p.set || {};
      for (const k of Object.keys(set)) {
        if (!(k in shapeParams) || k === 'id') throw new Error(`edit_shape cannot set '${k}'`);
        if (['center', 'from', 'to'].includes(k)) checkRef(state, set[k]);
        if (k === 'via' && set[k] != null) checkVia(state, { kind: s.kind, via: set[k] });
        if (set[k] === null) delete s[k]; else s[k] = set[k];
      }
      if (('mesh' in set || 'via' in set) && s.mesh === 'solid' && s.via?.length) throw new Error(MESH_VIA);
      if ('camber' in set && set.camber != null) checkShapeExtras({ kind: s.kind, camber: s.camber });
      checkFacet(s.facet); checkIris(s, parseColor);
      checkMaterialFields(state, s, parseColor);
    }),
  },
  mark: {
    group: 'flesh',
    summary: "A field mark that is GEOMETRY: the surface of a part inside a region (any shape kind, placed like a paint shape) is cut out exactly at the region's edge, lifted a hair and emitted as a part of its own (mark_<id>) in the mark's colour and material, with the base's skin weights, so it bends with it. Unlike paint it cannot be blended away by simplification or washed across a coarse panel: a wing bar, an eye stripe, a breast band, a panel line, a decal on a solid. Costs the triangles under it, plus the cut at its edge: each mark is its own cut (on a thin part 80-120 tris each, and overlapping marks double the triangles where they overlap), so make a band ONE loft region (sections following the edge), not a chain of capsules, or give the pieces join. A mark is an open patch, so add_lods keeps it at full detail in every level (the part under it simplifies as usual): keep marks few and big.",
    params: {
      id: { type: 'string', required: true, desc: 'Unique id; the part is named mark_<id>.' },
      on: { type: 'string', default: 'body', desc: 'The part it marks: a flesh group ("body", "wing.L") or a solid name.' },
      kind: { type: 'enum', enum: Object.keys(SHAPE_KINDS), required: true, desc: 'Region shape, same fields as add_shape: ' + Object.entries(SHAPE_KINDS).map(([k, v]) => `${k}(${v})`).join('; ') },
      center: shapeParams.center, from: shapeParams.from, to: shapeParams.to, via: shapeParams.via, radius: shapeParams.radius, tipRadius: shapeParams.tipRadius, radii: shapeParams.radii, size: shapeParams.size,
      thickness: shapeParams.thickness, rounding: shapeParams.rounding, rotation: shapeParams.rotation, sections: shapeParams.sections, front: shapeParams.front, power: shapeParams.power,
      color: P.color, ...matParams,
      raise: { type: 'number', desc: 'How far it sits off the surface, metres (default 0.2 x the group voxel, at least 1.5 mm): enough not to z-fight.' },
      join: { type: 'string', desc: "Id of an earlier mark on the same part: this region is unioned into that mark's cut (ONE part mark_<that id>, its colour, material and raise), so a band built from overlapping pieces costs one cut and no doubled triangles where they overlap. Give the same on. mirror: the twin joins the twin." },
      side: { type: 'enum', enum: ['both', 'outside'], desc: "outside = only the surface facing out: on a hollow part (add_shell garment, a solid hollowed by boolean) a region that reaches through the wall does not also mark the inside wall. Default both." },
      mirror: P.mirror,
    },
    example: { op: 'mark', id: 'wingbar.L', on: 'wing.L', kind: 'box', center: { at: 'wing_2.L.mid', offset: [0, 0, 0] }, size: [0.5, 0.2, 0.06], color: 'white', mirror: true },
    apply(state, p) {
      const one = (q) => {
        for (const k of ['center', 'from', 'to']) if (q[k] != null) checkRef(state, q[k]);
        checkVia(state, q);
        const need = { sphere: ['center', 'radius'], ellipsoid: ['center', 'radii'], capsule: ['from', 'to', 'radius'], cone: ['from', 'to', 'radius'], box: ['center', 'size'], cylinder: ['from', 'to', 'radius'], torus: ['center', 'radius', 'thickness'], loft: ['from', 'to', 'sections'] }[q.kind];
        for (const k of need) if (q[k] == null) throw new Error(`mark ${q.kind} needs '${k}' (needs: ${need.join(', ')})`);
        checkShapeExtras(q);
        parseColor(q.color); checkMaterialFields(state, q, parseColor);
        if (q.raise != null && !(q.raise >= 0)) throw new Error('mark.raise: metres, 0 or more');
        if (q.join != null) {
          const t = (state.marks || []).find((m) => m.id === q.join);
          if (!t) throw new Error(`mark.join: no earlier mark '${q.join}' (marks: ${(state.marks || []).map((m) => m.id).join(', ') || 'none'})`);
          if (q.on !== t.on) throw new Error(`mark '${q.id}' joins '${q.join}', which is on '${t.on}', not '${q.on}' (a join is one cut on one part)`);
        }
        if ((state.marks ||= []).some((m) => m.id === q.id)) throw new Error(`mark id '${q.id}' already exists (remove_mark first)`);
        const known = [...new Set(state.shapes.map((s) => s.group || 'body')), ...state.solids.map((s) => s.name)];
        if (!known.includes(q.on)) { const h = closestName(q.on, known); throw new Error(`mark.on: no flesh group or solid '${q.on}'${h ? `; did you mean '${h}'?` : `. Known: ${known.slice(0, 30).join(', ') || '(none yet: add the shapes first)'}`}`); }
        const m = { ...q }; delete m.op; delete m.mirror;
        state.marks.push(m);
        return m.id;
      };
      const id = one(p);
      if (!p.mirror) return { id, part: `mark_${id}` };
      const mp = mirrorParams(p); mp.on = mirrorName(p.on); if (mp.id === p.id) mp.id = `${p.id}~m`;
      if (p.join != null) { const j = mirrorName(p.join); mp.join = j !== p.join ? j : (state.marks || []).some((m) => m.id === `${p.join}~m`) ? `${p.join}~m` : p.join; }
      const same = JSON.stringify({ ...mp, id: 0 }) === JSON.stringify({ ...p, id: 0 });
      if (same) return { id, part: `mark_${id}`, mirrored: false, note: 'centred: mirrors onto itself, applied once' };
      const id2 = one(mp);
      return { id, mirrorId: id2, parts: [`mark_${id}`, `mark_${id2}`] };
    },
  },
  attach_module: {
    group: 'hard-surface',
    open: true, // the module checks its own params (kit/modules.mjs)
    summary: 'Attach a ready-made module as a unit: its bones, joints, materials, parts, clips, overlap declarations, contract lines and the key-map sidecar the game reads. Kinds: ' + Object.entries(MODULES).map(([k, m]) => `${k} = ${m.summary} Params: ${Object.entries(m.params).map(([n, d]) => `${n}${d.required ? ' (required)' : ''}`).join(', ')}`).join(' | ') + ". guide {topic:'kit', module:'modules'} documents every param. The sidecar is exported in the metadata (check.meta.modules, <out>.meta.json, the GLB scene extras).",
    params: { kind: { type: 'enum', enum: Object.keys(MODULES), required: true, desc: 'Which module.' } },
    example: { op: 'attach_module', kind: 'kiss_lips', at: 'head.mid', scale: 0.65, facing: 'z', door: 'none' },
    apply(state, p) {
      const { op, ...spec } = p;
      let r;
      try { r = attachModule(ctxFromState(state), spec); } catch (e) { throw new Error(String(e.message).replace(/^attachModule: /, '')); }
      for (const o of r.ops) OPS[o.op].apply(state, validate(o.op, o));
      (state.modules ||= []).push({ kind: r.kind, ...(r.bones ? { bones: r.bones } : {}), ...(r.parts ? { parts: r.parts } : {}), sidecar: r.sidecar });
      return { module: r.kind, ops: r.ops.length, ...(r.bones ? { bones: r.bones } : {}), ...(r.notes?.length ? { notes: r.notes } : {}), sidecar: r.sidecar };
    },
  },
  remove_mark: {
    group: 'flesh', summary: 'Delete a mark by id (mirror: its twin too).',
    params: { id: { type: 'string', required: true, desc: 'Mark id.' }, mirror: { ...P.mirror, desc: "Also delete the mirrored twin (wingbar.L -> wingbar.R, or the '<id>~m' a mirror:true mark made)." } },
    apply(state, p) {
      const ids = [p.id, ...(p.mirror ? [markTwin(state, p.id)].filter(Boolean) : [])];
      for (const id of ids) if (!(state.marks || []).some((m) => m.id === id)) throw new Error(`no mark '${id}' (marks: ${(state.marks || []).map((m) => m.id).join(', ') || 'none'})${state.shapes.some((s) => s.id === id) ? `; '${id}' is a flesh shape: remove_shape` : ''}`);
      state.marks = state.marks.filter((m) => !ids.includes(m.id));
      return { removed: ids };
    },
  },
  edit_mark: {
    group: 'flesh', summary: 'Change fields of an existing mark (id + only the fields to change, same names and checks as mark; null deletes a field). mirror: the twin gets the same edit reflected across x.',
    params: { id: { type: 'string', required: true, desc: 'Mark id.' }, set: { type: 'object', required: true, desc: 'Fields to change, same names as mark (kind, center, radius, color, raise, join, side...).' }, mirror: { ...P.mirror, desc: "Also edit the mirrored twin (wingbar.L -> wingbar.R, or the '<id>~m' a mirror:true mark made), reflected across x." } },
    example: { op: 'edit_mark', id: 'wingbar.L', set: { color: 'yellow', size: [0.5, 0.25, 0.06] }, mirror: true },
    apply(state, p) {
      const one = (id, set) => {
        const marks = state.marks || [], i = marks.findIndex((m) => m.id === id);
        if (i < 0) { const h = closestName(id, marks.map((m) => m.id)); throw new Error(`edit_mark: no mark '${id}'${h ? `; did you mean '${h}'?` : ` (marks: ${marks.map((m) => m.id).join(', ') || 'none'})`}${state.shapes.some((s) => s.id === id) ? `; '${id}' is a flesh shape: edit_shape` : ''}`); }
        for (const k of Object.keys(set)) if (!(k in OPS.mark.params) || k === 'id' || k === 'mirror') throw new Error(`edit_mark cannot set '${k}' (settable: ${Object.keys(OPS.mark.params).filter((x) => x !== 'id' && x !== 'mirror').join(', ')})`);
        const q = { ...marks[i] };
        for (const [k, v] of Object.entries(set)) if (v === null) delete q[k]; else q[k] = v;
        // the mark op's own checks, on the edited mark in its old place
        state.marks = marks.filter((_, j) => j !== i);
        try { OPS.mark.apply(state, validate('mark', q)); } catch (e) { state.marks = marks; throw new Error(String(e.message).replace(/ \(remove_mark first\)/, '')); }
        const m = state.marks.pop(); state.marks.splice(i, 0, m);
        return id;
      };
      const id = one(p.id, p.set || {});
      if (!p.mirror) return { id };
      const twin = markTwin(state, p.id);
      if (!twin) return { id, mirrored: false, note: 'no mirrored twin: edited once' };
      const ms = mirrorParams(p.set || {});
      if (typeof p.set?.on === 'string') ms.on = mirrorName(p.set.on);
      if (typeof p.set?.join === 'string') { const j = mirrorName(p.set.join); ms.join = j !== p.set.join ? j : (state.marks || []).some((m) => m.id === `${p.set.join}~m`) ? `${p.set.join}~m` : p.set.join; }
      return { id, mirrorId: one(twin, ms) };
    },
  },
  remove_shape: {
    group: 'flesh',
    summary: "Delete a shape by id, or every shape whose id matches a pattern with * / ? ('flesh:*' clears a starter body's limbs, 'eye*'): the reply lists the ids removed.",
    params: { id: { type: 'string', required: true, desc: "Shape id, or a pattern with * (any run) / ? (one character): 'flesh:*', 'eye*'. A pattern that matches nothing is an error. mirror with a sided pattern ('*.L') also removes its '*.R' twins." }, mirror: P.mirror },
    apply: (state, p) => {
      if (!isGlob(p.id) || state.shapes.some((s) => s.id === p.id)) return withMirror((st, q) => { req(st, q.id, 'shape'); st.shapes = st.shapes.filter((s) => s.id !== q.id); })(state, p);
      const pats = [p.id, ...(p.mirror && mirrorName(p.id) !== p.id ? [mirrorName(p.id)] : [])].map(globRe);
      const gone = state.shapes.filter((s) => pats.some((r) => r.test(s.id))).map((s) => s.id);
      if (!gone.length) throw new Error(`remove_shape: no shape id matches '${p.id}' (shapes: ${state.shapes.slice(0, 30).map((s) => s.id).join(', ') || 'none'}${state.shapes.length > 30 ? '...' : ''})${state.solids.some((s) => globRe(p.id).test(s.name)) ? `; solids match it: remove_solid {name:'${p.id}'}` : ''}`);
      state.shapes = state.shapes.filter((s) => !gone.includes(s.id));
      return { removed: gone };
    },
  },

  add_solid: {
    group: 'hard-surface',
    summary: 'Add an exact CSG solid (weapon, armour, prop). Combine with boolean. Attach rigidly with bone.',
    params: { ...solidParams,
      switchable: { type: 'bool', desc: 'A light, lamp or screen that clips turn on and off: the solid is drawn dark, and a glowing copy waits on the hidden bone <name>_lit. Switch it with add_clip lights:{<name>: [[0,0],[0.4,1]]}. Needs bone. The copy is made at build, so later booleans and edits reach both.' },
      grainFit: { type: 'bool', desc: 'Baked wood grain / brushing runs along each separate piece of this solid (every slat of a pattern, a turned brace) instead of along the longest side of its box in the world. The tools write it on new turned, patterned and from-to solids.' },
      off: { type: 'color', desc: "switchable: the colour while it is off (default: the solid's colour, darkened)." },
    },
    example: { op: 'add_solid', name: 'blade', kind: 'box', center: { at: 'hand.R.tail', offset: [0, 0, 0.35] }, size: [0.03, 0.01, 0.6], color: 'steel', bone: 'hand.R' },
    apply: withMirror((state, p) => {
      if (p.pattern?.split) { // one solid per copy, each on its own bone of a row (add_bone pattern): name_1..name_N
        const q = p.pattern;
        if (!(Number.isInteger(q.count) && q.count >= 1) || !Array.isArray(q.step) || q.axis != null) throw new Error("pattern split: {count, step:[dx,dy,dz], split:true} (a row; each copy is its own solid name_1..name_N, on bone '<row>_*' -> <row>_1..)");
        const m = /^(.*?)(\.[LR])?$/.exec(p.name), bm = typeof p.bone === 'string' ? /^(.*)_\*(\.[LR])?$/.exec(p.bone) : null, names = [];
        for (let i = 0; i < q.count; i++) {
          const name = `${m[1]}_${i + 1}${m[2] || ''}`, bone = bm ? `${bm[1]}_${i + 1}${bm[2] || ''}` : p.bone;
          if (bm && !state.bones.some((b) => b.name === bone)) throw new Error(`pattern split: no bone '${bone}' for copy ${i + 1} (make the row with add_bone {name:'${bm[1]}${bm[2] || ''}', pattern:{count:${q.count}, step}})`);
          const one = { ...p, name, bone, mirror: false }; delete one.pattern;
          OPS.add_solid.apply(state, one);
          if (i) shiftPrims(primsOf(state.solids.find((s) => s.name === name).csg), q.step.map((x) => x * i));
          names.push(name);
        }
        return { solids: names };
      }
      if (state.solids.some((s) => s.name === p.name)) throw new Error(`solid '${p.name}' already exists`);
      for (const k of ['center', 'from', 'to']) if (p[k] != null) checkRef(state, p[k]);
      if (p.bone) req(state, p.bone);
      if (p.facing != null) {
        if (p.kind !== 'torus') throw new Error(`facing is for torus solids (and add_text): turn a ${p.kind} with ${SOLID_NEED[p.kind].includes('from') ? 'from and to' : 'rotation'}`);
        p = { ...p, rotation: ringTurn(p, p.name) }; delete p.facing;
      }
      const need = SOLID_NEED[p.kind];
      for (const k of need) if (p[k] == null) throw new Error(`${p.kind} solid needs '${k}'`);
      if (p.kind === 'hull' && p.points == null && p.sections == null) throw new Error('hull solid needs points, or sections (rings across an axis: along a bone, or from + to)');
      if (p.kind !== 'tube') checkRingHull(p); checkTube(p);
      if (p.bones != null) {
        if (p.kind !== 'tube') throw new Error(`bones is for tube solids: a ${p.kind} rides one bone (bone)`);
        if (p.bone != null) throw new Error('tube: bone (it rides one, a horn) or bones (it bends along a chain, a tail), not both');
        if (!Array.isArray(p.bones) || !p.bones.length) throw new Error('tube.bones: a list of bone names, root first');
        for (const b of p.bones) req(state, b);
        if (p.pose != null || p.pattern || p.switchable) throw new Error('tube: bones does not go with pose, pattern or switchable');
      }
      if (p.along != null) { req(state, p.along); if (p.bone == null) p.bone = p.along; } // a ring hull along a bone rides it
      if (p.profile != null && p.kind !== 'tube' && (!Array.isArray(p.profile) || p.profile.length < 3 || p.profile.some((q) => !Array.isArray(q) || q.length !== 2 || q.some((v) => typeof v !== 'number')))) throw new Error(`${p.kind}.profile: at least 3 [x,y] number pairs`);
      if (p.kind === 'revolve' && p.profile.some((q) => q[0] < 0)) throw new Error('revolve.profile: radii (first numbers) must be >= 0');
      if (p.tubeSegments != null && (!['torus', 'helix'].includes(p.kind) || !(p.tubeSegments >= 3 && p.tubeSegments <= 64))) throw new Error(!['torus', 'helix'].includes(p.kind) ? `tubeSegments is for torus and helix solids (a ${p.kind} has no tube)` : `${p.kind} ${p.name}: tubeSegments 3 to 64`);
      if (p.kind === 'torus' && !(p.thickness > 0 && p.thickness < p.radius)) throw new Error(`torus ${p.name}: thickness (tube radius) must be > 0 and under radius (${p.radius})`);
      if (p.points != null) { if (p.kind !== 'tube') if (!Array.isArray(p.points) || p.points.length < (p.sections ? 0 : p.radius ? 2 : 4)) throw new Error(`hull.points: at least ${p.radius ? 2 : 4} points (or joint refs)`); for (const q of p.points) checkRef(state, q); }
      // a coordinate computed from a missing value (NaN, saved as null) built an EMPTY solid with no error: refuse it
      const bad = (q) => Array.isArray(q) && q.some((v) => v == null || !Number.isFinite(Number(v)));
      for (const k of ['center', 'from', 'to', 'size']) if (bad(p[k])) throw new Error(`${p.kind}.${k}: finite numbers, got ${JSON.stringify(p[k])} (a value computed from something missing?)`);
      if (Array.isArray(p.points) && p.points.some(bad)) throw new Error(`${p.kind}.points: finite numbers, got ${JSON.stringify(p.points.find(bad))} (a point computed from something missing?)`);
      checkBevel(p);
      for (const k of ['chamfer', 'round', 'depth']) if (p[k] != null && !Array.isArray(p[k]) && !(p[k] > 0)) throw new Error(`${p.kind}.${k} must be > 0`);
      if (p.chamfer && p.round) throw new Error(`${p.kind}: chamfer or round, not both`);
      if ((p.chamfer || p.round) && !['box', 'extrude'].includes(p.kind)) throw new Error(`chamfer/round are for box and extrude solids (a ${p.kind} has no straight edges to bevel)`);
      checkHelix(p, state);
      if (p.kind === 'box' && (p.chamfer || p.round) * 2 >= Math.min(...p.size)) throw new Error(`box ${p.name}: ${p.chamfer ? 'chamfer' : 'round'} ${p.chamfer || p.round} is too big for its smallest side ${Math.min(...p.size)} (keep it under half)`);
      if (p.pattern) {
        const q = p.pattern;
        // (count 1 = the one solid, no copies: generators compute counts from dimensions, and a row of one happens)
        if (!(q.count >= 1 && Number.isInteger(q.count))) throw new Error('pattern.count: an integer >= 1');
        if (q.count > 1 && !q.step && !q.axis) throw new Error('pattern: give step:[dx,dy,dz] (a row) or axis + center (round an axis)');
        if (q.center != null) checkRef(state, q.center);
      }
      for (const c of [p.color, p.tipColor, p.edgeColor, ...(p.sideColors || []), ...(Array.isArray(p.colors) ? p.colors : [])]) if (c != null) parseColor(c);
      checkMaterialFields(state, p, parseColor);
      if (p.pose != null) {
        if (!p.bone) throw new Error(`solid '${p.name}': pose needs a bone (the part that carries it back to the bind pose)`);
        if (!state.poses[p.pose]) throw new Error(`solid '${p.name}': unknown pose '${p.pose}' (add_pose first). Poses: ${Object.keys(state.poses).join(', ') || '(none)'}`);
      }
      let lamp = null;
      if (p.switchable) {
        if (!p.bone) throw new Error(`solid '${p.name}': switchable needs a bone (the light rides it)`);
        const bone = p.name.replace(/(\.[LR])?$/, '_lit$1');
        if (state.bones.some((b) => b.name === bone)) throw new Error(`solid '${p.name}': switchable makes the bone '${bone}', which exists already`);
        const mid = (a, b) => a.map((v, i) => (v + b[i]) / 2);
        const at = p.center != null ? resolvePoint(state, p.center) : p.from != null ? mid(resolvePoint(state, p.from), resolvePoint(state, p.to ?? p.from))
          : p.points?.length ? p.points.map((q) => resolvePoint(state, q)).reduce((a, q) => a.map((v, i) => v + q[i] / p.points.length), [0, 0, 0]) : mid(req(state, p.bone).head, req(state, p.bone).tail);
        lamp = { bone, off: p.off ?? darkOf(p.color) };
        state.bones.push({ name: bone, parent: p.bone, head: at, tail: [at[0], at[1] + 0.02, at[2]], hideAtRest: true });
      }
      const prim = { ...p }; delete prim.mirror; delete prim.op; delete prim.bone; delete prim.bones; delete prim.name; delete prim.color; delete prim.switchable; delete prim.off; delete prim.grainFit;
      if (p.pose != null) prim.poseBone = p.bone;
      for (const k of MATERIAL_FIELDS) delete prim[k];
      delete prim.smooth; delete prim.stretchy; if (p.stretchy && !p.bones?.length) throw new Error(`solid '${p.name}': stretchy goes with bones (the two or more it is stretched between)`);
      const mat = Object.fromEntries(MATERIAL_FIELDS.filter((k) => p[k] != null).map((k) => [k, p[k]]));
      state.solids.push({ name: p.name, csg: { prim }, color: p.color, bone: p.bone || null, ...(p.bones ? { bones: p.bones } : {}), ...mat, ...(p.smooth ? { smooth: true } : {}), ...(p.stretchy ? { stretchy: true } : {}), ...(lamp ? { lamp } : {}), ...(p.grainFit ? { grainFit: true } : {}) });
    }),
  },
  add_pose: {
    group: 'hard-surface',
    summary: 'Name a pose of the rig, so solids can be authored as they should look in it (add_solid pose). Give joint values directly, or a clip and a time. Plates that must form one surface only when the rig is folded are modelled in the folded pose, in place, and ride their bones back to the bind pose.',
    params: {
      name: { type: 'string', required: true, desc: 'Pose name, e.g. "folded", "doors_shut".' },
      joints: { type: 'object', desc: '{bone: value}: degrees for a hinge, metres for a slide, [rx,ry,rz] for a free or ball joint. Joints not listed stay at bind (followers still follow).' },
      moves: { type: 'object', desc: '{bone: [dx,dy,dz]} translation offsets from bind, in the parent frame.' },
      root: { type: 'vec3', desc: 'Offset of the root bones (default none, so coordinates stay near the bind pose).' },
      clip: { type: 'string', desc: 'Take the pose from this clip instead (it may be added by a later op). IK, aim and pistons are solved as in the clip.' },
      t: { type: 'number', desc: 'Clip time in seconds (default: the end of the clip).' },
      ik: { type: 'bool', default: false, desc: 'joints form: also solve IK and aim constraints (pistons always follow).' },
      limits: { type: 'bool', default: false, desc: 'check tests the joint limits on this side of the pose WITH the rig in this pose instead of from the bind pose: a knee that only reaches its fold limit once the rest of the body has folded is not pushed there alone. Needs joints.' },
    },
    example: { op: 'add_pose', name: 'folded', joints: { 'thigh.L': -70, 'shin.L': 110, 'thigh.R': -70, 'shin.R': 110 } },
    apply(state, p) {
      if (p.clip != null && (p.joints || p.moves)) throw new Error('add_pose: give joints/moves or a clip, not both');
      if (p.clip == null && !p.joints && !p.moves && !p.root) throw new Error('add_pose: give joints, moves, root or a clip');
      if (p.limits && !p.joints) throw new Error('add_pose.limits: needs joints');
      for (const fam of [p.joints, p.moves]) for (const b of Object.keys(fam || {})) req(state, b);
      for (const [b, v] of Object.entries(p.joints || {})) if (!(typeof v === 'number' && Number.isFinite(v)) && !(Array.isArray(v) && v.length === 3 && v.every(Number.isFinite))) throw new Error(`add_pose.joints.${b}: a number (hinge degrees or slide metres) or [rx,ry,rz], got ${JSON.stringify(v)}`);
      for (const [b, v] of Object.entries(p.moves || {})) if (!(Array.isArray(v) && v.length === 3 && v.every(Number.isFinite))) throw new Error(`add_pose.moves.${b}: [dx,dy,dz]`);
      const { op, name, ...def } = p;
      state.poses[name] = def;
      return { pose: name };
    },
  },
  allow_overlap: {
    group: 'hard-surface',
    summary: 'Declare that two rigid parts are meant to overlap (a telescope stage inside its sleeve, a pin through a lug, a rod in a guide): check no longer reports them as clashing with each other. Say why: the list is part of the doc and check returns it. Names given by solid or group still hold after settings mergeByMaterial / mergeSolids, so merging can go on last.',
    params: {
      a: { type: 'string', required: true, desc: 'A part: a solid, a flesh group (add_shape group, or rigid_<bone> for an ungrouped rigid shape), a merged part (mergeSolids names it after its bone), a mark (mark_<id>); or a bone name (every rigid part on that bone); or a pattern with * over part names (e.g. "ram_*", "*.L").' },
      b: { type: 'string', required: true, desc: 'The other part or pattern.' },
      why: { type: 'string', required: true, desc: 'What the overlap is, in a few words.' },
      max: { type: 'number', desc: 'Largest overlap allowed, in cm^3. With it the pair stays under test and is reported once it passes that volume (a pin may sit in its lug, but not drive 3x deeper). check measures every declared pair (mech.allowedOverlaps[k].measured: bindCm3, worstCm3 with its clip and t): set max a little over worstCm3. Default: any overlap; the lite profile (RF_PROFILE=lite) requires it, 50 at most.' },
      mirror: P.mirror,
    },
    example: { op: 'allow_overlap', a: 'ram_stage1', b: 'ram_tube', why: 'telescoping ram stage inside its sleeve' },
    apply: withMirror((state, p) => {
      // a literal name resolves to a part (solid, flesh group, mark) or else a bone (all of its parts); check's
      // overlap and clash messages name flesh groups and merged parts, so those names work here too
      const bone = {};
      for (const k of ['a', 'b']) {
        if (p[k].includes('*')) continue;
        const parts = partNames(state);
        if (parts.has(p[k])) continue;
        if (state.bones.some((b) => b.name === p[k])) { bone[k] = true; continue; }
        const all = [...parts, ...state.bones.map((b) => b.name)], hint = closestName(p[k], all);
        throw new Error(`allow_overlap.${k}: no part or bone '${p[k]}'${hint ? `; did you mean '${hint}'?` : ''}. Parts: ${[...parts].slice(0, 30).join(', ')}${parts.size > 30 ? '...' : ''} (solids, flesh groups, marks), or a bone name for every part on it, or a pattern with *`);
      }
      if (p.max != null && !(p.max >= 0)) throw new Error('allow_overlap.max: cm^3, 0 or more');
      (state.overlaps ||= []).push({ a: p.a, b: p.b, why: p.why, ...(p.max != null ? { max: p.max } : {}), ...(bone.a ? { aBone: true } : {}), ...(bone.b ? { bBone: true } : {}) });
    }),
  },
  mech_audit: {
    group: 'hard-surface',
    summary: 'Turn on the mechanical audit in check, for any vehicle, robot or machine: every part connected to the structure in every pose, no undeclared overlap at rest, clips that chain or loop meet exactly, planted wheels and feet that do not skid, nothing under the ground. Each failure is a check warning measured on the frames the GLB carries, at the worst one. These are the faults an independent review otherwise finds: put one in every mechanical doc. A later mech_audit overrides the fields it gives.',
    params: {
      root: { type: 'strings', desc: 'Part names or patterns of the fixed structure, e.g. ["hull*"] (an entry that names no part but names a bone roots every rigid part on that bone), or "auto" (the biggest part on the bone nearest the root that carries parts). Every other rigid part must connect to it through parts that touch (within gap) in the bind pose, each add_pose, and through every clip. Flesh is a link too: rigid parts that touch or sit buried in one flesh group at bind, where it is skinned to their own bone chain (eyes on a flesh stalk, a core in a gel body), are joined through it (mech.audit.connectivity.onFlesh lists them); an entry naming a flesh group roots every rigid part on it. A joint is not a link: a hinged lid needs a modelled knuckle or pin touching both sides. Add "ground" (["hull*", "ground"]) and every part within gap of the ground at bind is rooted too: crates, bollards, props standing beside the structure. Omit = no connectivity test.' },
      free: { type: 'strings', desc: 'Parts allowed to float: exhaust plumes, projectiles, effects. Only the floating test is waived: they are still clash-tested, except while a clip scales them.' },
      gap: { type: 'number', default: 0.005, desc: 'Touching = closer than this, in metres.' },
      every: { type: 'number', default: 0.5, desc: 'Connectivity is tested every this many seconds of each clip, plus its first and last frame (0 = ends only).' },
      overlap: { type: 'bool', default: true, desc: 'Report parts on different bones buried in each other at rest unless allow_overlap declares the pair. (clash only sees overlap a pose ADDS, so a pin through a crank at rest is otherwise never seen.)' },
      loops: { type: 'bool', default: true, desc: 'Looping clips (loop not false) must end on their first pose.' },
      chains: { type: 'array', desc: 'Clips that play one after another: [["split","aa_track"], {from:"launch", to:"impact", root:"xz"}]. The last frame of `from` must equal the first of `to`. root "xz" forgives the root\'s travel along the ground, "all" any root travel. Overlay one-shots that play ON TOP of another clip (a pucker over the idle crouch): {from:"idle", to:"pucker", layer:true} compares only the bones the overlay keys (true = whichever of the two keys fewer bones; "from" / "to" = that clip), each in its parent\'s frame, so the overlay need not re-key the idle\'s root and legs; {bones:["lips_*"]} names them instead. Spring bones (add_spring) are simulated per clip, so a one-shot that ends mid-swing pops into the next clip even when the keys meet (the warning says so); springs:false on a chain compares the keyed poses without springs (an engine that crossfades clips). The warning names the worst bone and the HIGHEST bone whose own pose differs (the one to re-key), with its keys at both sides. set_joint period counts for chains as for loops.' },
      clash: { type: 'array', desc: 'Part pairs kept under the limit and clip-clash tests even when allow_overlap or an effect bone would skip them, or a free part while a clip scales it: [["lips_*", "pip_f*"]] (kissing lips are allowed through their door, but the door must not flap into them mid-clip). A clash is reported when a pose adds more than 4% of the smaller part and 2 cm^3.' },
      travel: { type: 'strings', desc: 'Looping clips whose root travels on purpose (root motion): the loop test forgives the root\'s ground travel.' },
      contacts: { type: 'array', desc: 'Planted points: [{bone, at, clip (one name, a list of names, or left out for every clip), from?, to?, slide?, height?, ground?, rootSpeed?, name?}]. rootSpeed (m/s, a number = along +z, or [x,y,z]): the clip walks IN PLACE and the game moves the root at that speed, so the planted point must slide back with the ground (tests the real walk clip, no travel copy needed). A point on a bone (bind coordinates or a joint ref) that must stay put on the ground from..to (default the whole clip): it may slide at most `slide` m (default 0.01; false = rolling, height only) and must stay within `height` (default 0.01) of the ground. glide:true = a foot that slides on purpose (on a slide or skid): its slide and drag are measured and said as info, never warned. On a wheel use the axle or strut bone, not the spinning wheel, or test the rim itself: {bone: <the spinning wheel>, wheel: true, radius, axis? (default its hinge axis), at? (the centre, default bone head)}: the lowest rim point stays within height of the ground and the contact patch slips at most slide m over the window (a spin that does not match the travel slides it).' },
      skinClash: { type: 'array', desc: 'Rigid parts against skinned flesh, which the clash test never sees (blades over fingers, a plate over knuckles): [{rigid: "blade*", skin: "hand", min?: metres}]. Every clip frame (and bind) poses the skin as the GLB plays it; a skin vertex inside the rigid part (or nearer than min) is reported as skin-clash at the worst frame. Results in mech.audit.skinClash.' },
      ground: { type: 'object|false', desc: '{y: 0, tol: 0.01, skip: [patterns], clips: {swim: false, dig: {tol: 0.05}}} (on by default): no rigid part goes under the ground by more than tol in any frame. clips: per clip, false = not tested (a swim clip whose legs hang under the water line), {tol} = its own tolerance; the contract\'s ground.clips counts too. false = off (a mounted or flying-only model).' },
      poseMm: { type: 'number', default: 1, desc: 'Seam and loop tolerance: millimetres.' },
      poseDeg: { type: 'number', default: 0.5, desc: 'Seam and loop tolerance: degrees.' },
    },
    example: { op: 'mech_audit', root: ['hull*'], free: ['plume*'], chains: [['split', 'aa_track'], ['aa_track', 'aa_fire']], contacts: [{ bone: 'gear_strut.L', at: [1.2, 0, 0.4], clip: 'land', from: 1.8 }] },
    apply(state, p) {
      for (const c of p.chains || []) {
        const ok = (Array.isArray(c) && c.length >= 2 && c.length <= 3 && typeof c[0] === 'string' && typeof c[1] === 'string') || (c && typeof c === 'object' && typeof c.from === 'string' && typeof c.to === 'string');
        if (!ok) throw new Error(`mech_audit.chains: each entry is ["from","to"] or {from, to, root?}, got ${JSON.stringify(c)}`);
        const root = Array.isArray(c) ? c[2] : c.root;
        if (root != null && !['xz', 'all'].includes(root)) throw new Error(`mech_audit.chains root: "xz" or "all", got ${JSON.stringify(root)}`);
      }
      for (const c of p.contacts || []) {
        if (!c || typeof c !== 'object' || typeof c.bone !== 'string') throw new Error(`mech_audit.contacts: each needs a bone, got ${JSON.stringify(c)}`);
        if (c.clip != null && !(typeof c.clip === 'string' || (Array.isArray(c.clip) && c.clip.length > 0 && c.clip.every((x) => typeof x === 'string' && x)))) throw new Error(`mech_audit.contacts.clip: a clip name, a list of names, or left out for every clip; got ${JSON.stringify(c.clip)}`);
        req(state, c.bone);
        if (c.at != null) checkRef(state, c.at);
        for (const k of ['from', 'to', 'ground']) if (c[k] != null && typeof c[k] !== 'number') throw new Error(`mech_audit.contacts.${k}: a number`);
        for (const k of ['slide', 'height']) if (c[k] != null && c[k] !== false && typeof c[k] !== 'number') throw new Error(`mech_audit.contacts.${k}: metres, or false to skip`);
        if (c.rootSpeed != null && !(typeof c.rootSpeed === 'number' || (Array.isArray(c.rootSpeed) && c.rootSpeed.length === 3 && c.rootSpeed.every(Number.isFinite)))) throw new Error('mech_audit.contacts.rootSpeed: m/s along +z, or [x,y,z]');
        if (c.glide != null && typeof c.glide !== 'boolean') throw new Error('mech_audit.contacts.glide: true for a foot that slides on purpose (its drag is reported as info)');
        if (c.wheel != null && typeof c.wheel !== 'boolean') throw new Error('mech_audit.contacts.wheel: true to test a rolling wheel rim (with radius)');
        if (c.wheel && !(c.radius > 0)) throw new Error('mech_audit.contacts: a wheel contact needs radius (metres, the rim the wheel rolls on): {bone, wheel: true, radius, axis?}');
        if (!c.wheel && (c.radius != null || c.axis != null)) throw new Error('mech_audit.contacts: radius / axis are for a wheel contact; add wheel: true');
        if (c.axis != null && !(Array.isArray(c.axis) ? c.axis.length === 3 && c.axis.every(Number.isFinite) : ['x', 'y', 'z', '-x', '-y', '-z', 'roll', '-roll'].includes(c.axis))) throw new Error("mech_audit.contacts.axis: the wheel's axle at bind, 'x' | 'y' | 'z' | 'roll' or [x,y,z]");
      }
      for (const s of p.skinClash || []) {
        const name = (v) => typeof v === 'string' || (Array.isArray(v) && v.length && v.every((x) => typeof x === 'string'));
        if (!s || !name(s.rigid) || !name(s.skin)) throw new Error(`mech_audit.skinClash: each entry is {rigid: "<rigid part or pattern>", skin: "<flesh part or pattern>", min?: metres}, got ${JSON.stringify(s)}`);
        if (s.min != null && !(typeof s.min === 'number' && s.min >= 0)) throw new Error('mech_audit.skinClash.min: metres, 0 or more (the clearance the skin keeps)');
      }
      for (const c of p.chains || []) if (!Array.isArray(c)) {
        if (c.layer != null && ![true, false, 'from', 'to'].includes(c.layer)) throw new Error(`mech_audit.chains layer: true, "from" or "to", got ${JSON.stringify(c.layer)}`);
        if (c.bones != null && (!Array.isArray(c.bones) || c.bones.some((x) => typeof x !== 'string'))) throw new Error('mech_audit.chains bones: a list of bone names or patterns');
        if (c.springs != null && c.springs !== false) throw new Error('mech_audit.chains springs: false (compare the keyed poses without spring motion) or left out');
      }
      for (const c of p.clash || []) if (!Array.isArray(c) || c.length !== 2 || c.some((x) => typeof x !== 'string')) throw new Error(`mech_audit.clash: each entry is ["partA", "partB"] (names or * patterns), got ${JSON.stringify(c)}`);
      if (p.ground != null && p.ground !== false && (typeof p.ground !== 'object' || Array.isArray(p.ground))) throw new Error('mech_audit.ground: {y, tol, skip, clips} or false');
      if (p.ground?.clips != null) {
        if (typeof p.ground.clips !== 'object' || Array.isArray(p.ground.clips)) throw new Error('mech_audit.ground.clips: {clipName: false | {tol}}, e.g. {swim: false}');
        for (const [n, r] of Object.entries(p.ground.clips)) if (!(r === false || r === true || (r && typeof r === 'object' && (r.tol == null || typeof r.tol === 'number')))) throw new Error(`mech_audit.ground.clips.${n}: false (not tested) or {tol: metres}, got ${JSON.stringify(r)}`);
      }
      const { op, ...def } = p;
      if (def.ground === false) def.ground = { off: true };
      state.audit = { ...(state.audit || {}), ...def };
      return { audit: Object.keys(state.audit) };
    },
  },
  boolean: {
    group: 'hard-surface',
    summary: 'Combine two solids: target = target (union|subtract|intersect) tool. The tool solid is consumed (keepTool keeps it).',
    params: {
      target: { type: 'string', required: true, desc: 'Solid that keeps its name/colour/bone.' },
      tool: { type: 'string', required: true, desc: 'Solid that is merged in / cut away (removed afterwards).' },
      mode: { type: 'enum', enum: ['union', 'subtract', 'intersect'], default: 'union', desc: 'Boolean.' },
      paint: { type: 'enum', enum: ['tool', 'target'], desc: "'tool' = the faces the tool leaves behind take the tool's colour and material, when the tool was given one (a near-black cutter leaves a dark opening, no liner part needed). 'target' = everything takes the target's. New subtracts get 'tool'." },
      keepTool: { type: 'bool', desc: 'true = the tool solid stays as well (to cut a second part with the same cutter).' },
      mirror: P.mirror,
    },
    example: { op: 'boolean', target: 'helmet', tool: 'visor_slot', mode: 'subtract' },
    apply: withMirror((state, p) => {
      req(state, p.target, 'solid'); req(state, p.tool, 'solid');
      const t = state.solids.find((s) => s.name === p.target), u = state.solids.find((s) => s.name === p.tool);
      for (const s of [t, u]) if (isWeb(s)) throw new Error(s.csg.prim.kind === 'cloud' ? `boolean: '${s.name}' is a cloud (add_cloud), which cannot be cut or joined. Shape it with size, points, radius, lump and puffs` : `boolean: '${s.name}' is a web (add_membrane), a thin skin that cannot be cut or joined. Shape it with edge, from, reach, fray and tears`);
      for (const s of [t, u]) if (s.bones) throw new Error(`boolean: '${s.name}' is a tube that bends along bones, which cannot be combined with another solid. Give it one bone, or let the two overlap`);
      const posed = (n, f) => { if (n.prim) { if (n.prim.pose != null) f(n.prim); } else for (const c of Object.values(n)[0]) posed(c, f); };
      for (const n of [t.csg, u.csg]) posed(n, (q) => { if (q.poseBone !== t.bone) throw new Error(`boolean: '${p.tool}' or '${p.target}' was authored in pose '${q.pose}' on bone '${q.poseBone}', but the result rides '${t.bone}'. Author both on the same bone`); });
      // paint 'tool': note the tool's own colour / material on its primitives (a nested boolean keeps what it has)
      const look = Object.fromEntries(['color', ...MATERIAL_FIELDS].filter((k) => u[k] != null).map((k) => [k, u[k]]));
      const mark = (n) => (n.prim ? { prim: { ...n.prim, look: n.prim.look ?? look } } : { [Object.keys(n)[0]]: Object.values(n)[0].map(mark) });
      t.csg = { [p.mode]: [t.csg, p.paint === 'tool' && Object.keys(look).length ? mark(u.csg) : u.csg] };
      if (p.keepTool) return;
      if (u.lamp) state.bones = state.bones.filter((b) => b.name !== u.lamp.bone);
      state.solids = state.solids.filter((s) => s !== u);
    }),
  },
  copy_solid: {
    group: 'hard-surface',
    summary: "A second solid of the same shape, booleans included: copy it BEFORE cutting it to make a hollow shell's inner, its glass or a door from one hull instead of typing the points again.",
    params: {
      from: { type: 'string', required: true, desc: 'The solid to copy.' },
      name: { type: 'string', required: true, desc: 'Name of the copy.' },
      color: { type: 'color', desc: 'New colour (default: the same).' },
      material: { type: 'string', desc: 'New material (default: the same).' },
      bone: { type: 'string', desc: 'Bone the copy rides (default: the same).' },
      translate: { type: 'vec3', desc: 'Move the copy by [dx,dy,dz] metres.' },
    },
    example: { op: 'copy_solid', from: 'shell', name: 'glass', color: '#88aacc', translate: [0, 0, 0] },
    apply(state, p) {
      req(state, p.from, 'solid');
      if (state.solids.some((s) => s.name === p.name)) throw new Error(`solid '${p.name}' already exists`);
      const src = state.solids.find((s) => s.name === p.from);
      if (src.lamp) throw new Error(`copy_solid: '${p.from}' is switchable (a light has its own hidden bone): add the second light with add_solid switchable:true`);
      const s = structuredClone(src); s.name = p.name;
      if (p.color != null) { parseColor(p.color); s.color = p.color; }
      if (p.material != null) { s.material = p.material; checkMaterialFields(state, s, parseColor); }
      if (p.bone != null) {
        req(state, p.bone);
        if (primsOf(s.csg).some((q) => q.pose != null)) for (const q of primsOf(s.csg)) if (q.pose != null) q.poseBone = p.bone;
        s.bone = p.bone;
      }
      if (p.translate) shiftPrims(primsOf(s.csg), p.translate);
      state.solids.push(s);
      return { solid: s.name };
    },
  },
  edit_solid: {
    group: 'hard-surface',
    summary: 'Change an existing solid: set:{color, bone, segments, material...} on any solid, set:{center, size, from, to, radius, thickness...} (its add_solid fields, inside set) on one not yet combined by boolean, or translate:[dx,dy,dz] any solid (booleans included).',
    params: {
      name: { type: 'string', required: true, desc: 'Solid name.' },
      set: { type: 'object', desc: 'Fields to change, same names as add_solid (null deletes a field). Geometry fields need a solid that is still a single primitive.' },
      translate: { type: 'vec3', desc: 'Move the whole solid by [dx,dy,dz] metres (works after booleans; joint refs keep following their bones).' },
      mirror: P.mirror,
    },
    example: { op: 'edit_solid', name: 'helmet', translate: [0, 0.03, 0], set: { color: 'gold' } },
    // mirror: the .R twin gets the same edit reflected across x (points, centres, hull points, translate), as add_solid
    // mirror does; it used to copy the .L coordinates verbatim onto the .R solid
    apply: withSolidKind(withMirror((state, p) => {
      req(state, p.name, 'solid');
      if (!p.set && !p.translate) throw new Error('edit_solid needs set and/or translate');
      const s = state.solids.find((x) => x.name === p.name);
      if (isWeb(s)) { const w = s.csg.prim.kind === 'feathers' ? ['a feathered wing', 'add_feathered_wing'] : s.csg.prim.kind === 'cloud' ? ['a cloud', 'add_cloud'] : ['a web', 'add_membrane']; throw new Error(`edit_solid: '${p.name}' is ${w[0]}. Run ${w[1]} again with name '${p.name}' and what should change: it replaces the old one (or set_ops its ${w[1]})`); }
      if (s.csg.prim?.kind === 'torus' && p.set?.facing != null) { p = { ...p, set: { ...p.set, rotation: ringTurn(p.set, p.name) } }; delete p.set.facing; }
      const geo = ['center', 'size', 'from', 'to', 'radius', 'tipRadius', 'rotation', 'chamfer', 'round', 'profile', 'depth', 'taper', 'degrees', 'points', 'pattern', 'text', 'height', 'weight', 'spacing', 'align', 'facing', 'along', 'sections', 'sides', 'phase', 'front', 'edges', 'turns', 'pitch', 'thickness', 'radii', 'rings', 'tipColor', 'tipFrom', 'edgeColor', 'sideColors', 'closed'];
      const prims = [];
      const walk = (n) => { if (n.prim) prims.push(n.prim); else for (const c of Object.values(n)[0]) walk(c); };
      walk(s.csg);
      for (const [k, v] of Object.entries(p.set || {})) {
        if (k === '__kind' || k === '__own') continue;
        if (k === '_mirror') { if (s.csg.prim) { if (v) s.csg.prim._mirror = true; else delete s.csg.prim._mirror; } continue; } // (mirror:true on a ring hull's sections)
        if (k === 'color') { if (v != null) parseColor(v); s.color = v; }
        else if (MATERIAL_FIELDS.includes(k)) { if (v == null) delete s[k]; else s[k] = v; checkMaterialFields(state, s, parseColor); }
        else if (k === 'bone') {
          if (v != null) req(state, v);
          if (prims.some((q) => q.pose != null)) { if (!v) throw new Error(`solid '${p.name}' is authored in a pose, so it needs a bone`); for (const q of prims) if (q.pose != null) q.poseBone = v; }
          s.bone = v || null; if (v) delete s.bones;
        }
        else if (k === 'bones') { if (s.csg.prim?.kind !== 'tube') throw new Error('bones is for tube solids'); if (v == null) delete s.bones; else { for (const b of v) req(state, b); s.bones = v; s.bone = null; } }
        else if (k === 'segments') { for (const q of prims) if (v == null) delete q.segments; else q.segments = v; }
        else if (k === 'grainFit') { if (v) s.grainFit = true; else delete s.grainFit; }
        else if (k === 'stretchy') { if (v) s.stretchy = true; else delete s.stretchy; }
        else if (k === 'smooth') { if (v) s.smooth = true; else delete s.smooth; }
        else if (k === 'off') { if (!s.lamp) throw new Error(`solid '${p.name}' is not switchable: 'off' is a light's dark colour`); parseColor(v); s.lamp.off = v; }
        else if (k === 'switchable') throw new Error(`edit_solid cannot set switchable: remove_solid '${p.name}' and add it again with switchable:true (or set_ops the add_solid)`);
        else if (k === 'tubeSegments') {
          if (v != null && !(v >= 3 && v <= 64)) throw new Error('tubeSegments: 3 to 64');
          const tori = prims.filter((q) => q.kind === 'torus' || q.kind === 'helix'); if (!tori.length) throw new Error(`solid '${p.name}' has no torus or helix: tubeSegments is for torus and helix solids`);
          for (const q of tori) if (v == null) delete q.tubeSegments; else q.tubeSegments = v;
        }
        else if (geo.includes(k)) {
          if (!s.csg.prim) throw new Error(`solid '${p.name}' is a boolean of ${prims.length} primitives; '${k}' can't be set. Use translate, or rebuild it with set_ops.`);
          if (['center', 'from', 'to'].includes(k) && v != null) checkRef(state, v);
          if (k === 'points' && v != null) for (const q of v) checkRef(state, q);
          if (k === 'along' && v != null) { req(state, v); delete s.csg.prim.from; delete s.csg.prim.to; }
          if (v == null) delete s.csg.prim[k]; else s.csg.prim[k] = v;
        } else throw new Error(`edit_solid cannot set '${k}' (settable: color, ${MATERIAL_FIELDS.join(', ')}, bone, smooth, segments, tubeSegments, ${geo.join(', ')})`);
      }
      if (p.translate) shiftPrims(prims, p.translate);
      if (s.lamp) { // the hidden lit copy goes where the light goes
        const lit = state.bones.find((b) => b.name === s.lamp.bone);
        if (lit && p.translate) for (const e of ['head', 'tail']) lit[e] = lit[e].map((x, i) => x + p.translate[i]);
        if (lit && p.set?.bone) lit.parent = p.set.bone;
        if (p.set?.color != null && p.set.off == null) s.lamp.off = darkOf(p.set.color);
      }
      if (s.csg.prim) {
        for (const k of SOLID_NEED[s.csg.prim.kind] || []) if (s.csg.prim[k] == null) throw new Error(`${s.csg.prim.kind} solid needs '${k}'`);
        if (s.csg.prim.kind === 'hull' && s.csg.prim.points == null && s.csg.prim.sections == null) throw new Error('hull solid needs points or sections');
        if (s.csg.prim.kind !== 'tube') checkRingHull(s.csg.prim); checkTube({ ...s.csg.prim, bones: s.bones }); for (const c of [s.csg.prim.tipColor, s.csg.prim.edgeColor, ...(s.csg.prim.sideColors || []), ...(s.csg.prim.colors || [])]) if (c != null) parseColor(c);
        if (s.csg.prim.kind === 'text') checkTextPrim(s.csg.prim);
        else { checkBevel(s.csg.prim); checkHelix(s.csg.prim, state); }
        const q = s.csg.prim; if (q.kind === 'torus' && !(q.thickness > 0 && q.thickness < q.radius)) throw new Error(`torus ${p.name}: thickness (tube radius) must be > 0 and under radius (${q.radius})`);
      }
    })),
  },
  remove_solid: {
    group: 'hard-surface',
    summary: "Delete a solid, or every solid whose name matches a pattern with * / ? ('bolt_*'): the reply lists the names removed.",
    params: { name: { type: 'string', required: true, desc: "Solid name, or a pattern with * / ? ('rivet*'); a pattern that matches nothing is an error." }, mirror: P.mirror },
    apply: (state, p) => {
      const drop = (st, n) => {
        const lit = st.solids.find((s) => s.name === n)?.lamp?.bone;
        if (lit) st.bones = st.bones.filter((b) => b.name !== lit);
        st.solids = st.solids.filter((s) => s.name !== n);
      };
      if (!isGlob(p.name) || state.solids.some((s) => s.name === p.name)) return withMirror((st, q) => { req(st, q.name, 'solid'); drop(st, q.name); })(state, p);
      const pats = [p.name, ...(p.mirror && mirrorName(p.name) !== p.name ? [mirrorName(p.name)] : [])].map(globRe);
      const gone = state.solids.filter((s) => pats.some((r) => r.test(s.name))).map((s) => s.name);
      if (!gone.length) throw new Error(`remove_solid: no solid name matches '${p.name}' (solids: ${state.solids.slice(0, 30).map((s) => s.name).join(', ') || 'none'}${state.solids.length > 30 ? '...' : ''})${state.shapes.some((s) => globRe(p.name).test(s.id)) ? `; flesh shapes match it: remove_shape {id:'${p.name}'}` : ''}`);
      for (const n of gone) drop(state, n);
      return { removed: gone };
    },
  },

  add_text: {
    group: 'hard-surface',
    summary: 'Raised or engraved lettering (block capitals, chamfered corners; chamfer:false = square corners at about a third fewer triangles): labels, serial numbers, signs, buttons. A solid of its own (its own colour), or cut into another solid with cut.',
    params: {
      name: { type: 'string', desc: 'Solid name (default text_<n>). Edit later with edit_solid {set:{text, height, ...}}.' },
      text: { type: 'string', required: true, desc: 'The letters: A-Z (lower case comes out as capitals), 0-9, space, newline and . , : ; ! ? \' " - + = _ / * # % ( ) < > & ^.' },
      center: { ...P.point('Centre of the lettering (and of its thickness).'), required: true },
      height: { type: 'number', default: 0.04, desc: 'Cap height in metres, outside edge to outside edge.' },
      depth: { type: 'number', desc: 'Thickness along its face normal (default height x 0.2). Raised text: put center depth/2 out from the surface, minus a little so it sits in. Engraved (cut): center on the surface cuts depth/2 deep.' },
      facing: { type: 'dir', desc: 'Direction the letters face, [x,y,z] or "z", "-x"... (default +Z). They read upright: up is +Y, or on a face looking up/down, away from the viewer.' },
      rotation: { type: 'vec3', desc: 'Euler XYZ degrees instead of facing (local +X = reading direction, +Y = up, +Z = face).' },
      align: { type: 'enum', enum: ['center', 'left', 'right'], default: 'center', desc: 'Line alignment for several lines; the block is always centred on center.' },
      weight: { type: 'number', default: 0.15, desc: 'Stroke width as a share of height (0.08 thin .. 0.3 heavy).' },
      spacing: { type: 'number', default: 1, desc: 'Letter gap multiplier (1 = normal, 0.5 tight, 2 wide).' },
      chamfer: { type: 'bool', desc: 'false = the low-triangle letter: square-cornered strokes with no chamfered joints, about a third fewer triangles (a 5-letter label: ~630 tris chamfered, ~410 without). Default true.' },
      cut: { type: 'string', desc: 'Engrave: subtract the lettering from this solid (it keeps its own name, colour and bone; the text is not a solid of its own afterwards).' },
      color: P.color,
      ...matParams,
      bone: { type: 'string', desc: 'Rigidly attach to this bone (default: the cut solid\'s bone).' },
      mirror: P.mirror,
    },
    example: { op: 'add_text', name: 'serial', text: 'MK-2', center: [0, 1.2, 0.205], height: 0.05, facing: 'z', color: 'white', bone: 'chest' },
    apply: withMirror((state, p) => {
      checkText(p.text);
      checkRef(state, p.center);
      const prim = { kind: 'text', text: p.text, center: p.center, height: p.height, depth: p.depth ?? Math.round(p.height * 0.2 * 1e5) / 1e5, weight: p.weight, spacing: p.spacing, align: p.align, ...(p.chamfer === false ? { chamfer: false } : {}) };
      if (p.rotation) prim.rotation = p.rotation; else if (p.facing != null) prim.facing = p.facing;
      checkTextPrim(prim);
      parseColor(p.color);
      checkMaterialFields(state, p, parseColor);
      const { width, height } = textPolygons(p.text, prim);
      const size = [width, height].map((v) => Math.round(v * 1e4) / 1e4);
      if (p.cut != null) {
        req(state, p.cut, 'solid');
        const t = state.solids.find((s) => s.name === p.cut);
        if (p.bone && p.bone !== t.bone) throw new Error(`add_text: cut into '${p.cut}', which rides '${t.bone}': leave bone out`);
        const posed = (n) => (n.prim ? n.prim.pose != null : Object.values(n)[0].some(posed));
        if (posed(t.csg)) throw new Error(`add_text: '${p.cut}' is authored in a pose; engrave it with a text solid of its own and boolean`);
        t.csg = { subtract: [t.csg, { prim }] };
        return { cut: p.cut, size };
      }
      const name = p.name || autoSolid(state, 'text');
      if (state.solids.some((s) => s.name === name)) throw new Error(`solid '${name}' already exists`);
      if (p.bone) req(state, p.bone);
      const mat = Object.fromEntries(MATERIAL_FIELDS.filter((k) => p[k] != null).map((k) => [k, p[k]]));
      state.solids.push({ name, csg: { prim }, color: p.color, bone: p.bone || null, ...mat });
      return { name, size };
    }),
  },
  add_material: {
    group: 'materials',
    summary: 'Define a named surface material (PBR) that shapes and solids use with material:"<name>". Start from a preset with base, override metal/rough/emissive/glow.',
    params: {
      name: { type: 'string', required: true, desc: 'Material name, e.g. "hull_paint", "visor".' },
      base: { type: 'string', desc: 'Preset or earlier material to start from (' + Object.keys(MATERIAL_PRESETS).join(', ') + ').' },
      metal: matParams.metal, rough: matParams.rough, emissive: matParams.emissive, glow: matParams.glow, opacity: matParams.opacity,
      density: { type: 'number', desc: 'kg per cubic metre for physics masses (add_colliders); default the base\'s (flesh 1000, wood 700, metals ~3000 = a machine part, not solid metal).' },
      ao: { type: 'number', desc: "Baked ambient-occlusion strength 0..1 for surfaces of this material, in place of settings.ao (bake only): ao 0.3 keeps a packed or recessed part (a grille, a panel set into a hull) from going grey; ao 1 darkens a crevice fully." },
      texture: { type: 'string', desc: 'An image texture from <models>/textures (import_texture makes one, e.g. cropped from an old catalog page), projected on every surface of this material without UVs (triplanar). Shows in settings.textures "bake".' },
      textureScale: { type: 'number', desc: 'Metres per tile (default 0.1: a 256 px tile covers 10 cm).' },
      textureMode: { type: 'enum', enum: ['detail', 'color'], desc: 'detail (default): the image\'s light/dark modulates the shape\'s own colour (a sepia fur print -> brown fur on a brown shape); color: the image\'s colours replace it.' },
      textureStrength: { type: 'number', desc: 'How strongly (default 1; 0.4 = a subtle grain).' },
      textureBump: { type: 'number', desc: 'Also use the image as relief in the baked normal map: metres of height from dark to light (0.002 = a 2 mm pile).' },
      bump: { type: 'enum', enum: ['noise', 'grain', 'weave', 'fur', 'hair', 'ribs', 'leather'], desc: 'Fine procedural relief in the baked normal map: fur / hair (strands hanging straight down; for strands that follow the body use fur: true instead), weave (cloth threads), ribs (level cords), grain (suede, felt), leather, noise.' },
      bumpScale: { type: 'number', desc: 'Feature size of the bump in metres (fur 0.004, weave 0.004, ribs 0.012 = cord spacing).' },
      bumpDepth: { type: 'number', desc: 'Relief of the bump in metres (fur 0.003, weave 0.0006).' },
      fur: { type: 'bool', desc: 'Fur: in settings.textures "bake" the surface gets strands that follow the body (away from the nose: back over the head, down the body and limbs, out along the tail) in the base colour and the normal map, plus a soft sheen at grazing angles. The fur preset has it on; false turns it off for a material based on fur.' },
      furLength: { type: 'number', desc: 'Streak length as a multiple of the default (1; 2 = long combed fur, 0.4 = short plush).' },
      furWidth: { type: 'number', desc: 'Strand width in metres (default: 3 texels of the baked texture, the finest it can hold).' },
      furContrast: { type: 'number', desc: 'How strongly the strands lighten and darken the colour, 0..1 (default 0.3; 0 = relief and sheen only).' },
      furDepth: { type: 'number', desc: 'Strand relief in the normal map, metres (default 0.3 x the strand width; 0 = none).' },
      furSheen: { type: 'number', desc: 'Sheen strength 0..1 (default 0.35; 0 = none). Written as KHR_materials_sheen: viewers without it ignore it.' },
      feathers: { type: 'bool', desc: 'Feathers in settings.textures "bake": overlapping rows that follow the body (away from the beak, like fur), each with a shaft and a shadowed edge, in the colour and the normal map; smaller on the head and neck, larger on bones named wing / tail. The plumage preset has it.' },
      scales: { type: 'bool', desc: 'Scales in settings.textures "bake": the same overlapping rows with short rounded tiles and no shaft (reptiles, fish). The scaly preset has it.' },
      featherSize: { type: 'number', desc: 'Feather / scale width as a multiple of the default (1 = 12 texels of the baked texture; 2 = big bold feathers).' },
      featherContrast: { type: 'number', desc: 'How strongly the feathers / scales shade the colour, 0..1 (default 0.3).' },
      grain: { type: 'enum', enum: ['wood', 'brushed', 'none'], desc: 'Lines along the part in settings.textures "bake": wood = grain in the colour, roughness and normal map (the wood preset has it); brushed = fine brushing, mostly in the shine (the brushed preset has it); none = off for a material based on one of those. A solid runs along the longest side of its box, skin along its bones.' },
      grainScale: { type: 'number', desc: 'Line width as a multiple of the default (1 = 3 texels for wood, 2 for brushed; 2 = coarser).' },
      grainContrast: { type: 'number', desc: 'How strongly the lines lighten and darken the colour, 0..1 (wood 0.28, brushed 0.05).' },
      wear: { type: 'number', desc: 'Wear 0..1 in settings.textures "bake": sharp outward edges rubbed through, grime where the baked ambient occlusion is dark, a few scratches (0.6 = well used; the worn_metal and chipped_paint presets have it). 0 = none.' },
      wearUnder: { type: 'enum', enum: ['polish', 'pale', 'metal'], desc: 'What shows where it is worn through: polish = the same metal rubbed bright (default for metals), pale = a lighter, rougher version of the colour (default otherwise: wood, leather, plastic), metal = bare steel (paint over metal).' },
    },
    example: { op: 'add_material', name: 'visor', base: 'gloss', emissive: '#4fd8ff', glow: 1 },
    apply(state, p) {
      state.materials ||= {};
      if (MATERIAL_PRESETS[p.name]) throw new Error(`'${p.name}' is a preset name; pick another name (or use the preset directly)`);
      if (p.base != null && !MATERIAL_PRESETS[p.base] && !state.materials[p.base]) checkMaterialFields(state, { material: p.base }, parseColor);
      checkMaterialFields(state, p, parseColor);
      if (p.density != null && !(p.density > 0)) throw new Error(`add_material.density must be > 0 kg/m^3 (got ${p.density})`);
      if (p.ao != null && !(p.ao >= 0 && p.ao <= 1)) throw new Error(`add_material.ao must be 0..1 (the baked ambient-occlusion strength on this material; got ${p.ao})`);
      if (p.texture != null && !/^[\w.-]+$/.test(p.texture)) throw new Error(`add_material.texture: '${p.texture}' is not a texture name (letters, digits, _ . -; import_texture names it)`);
      if (p.textureScale != null && !(p.textureScale > 0)) throw new Error('add_material.textureScale must be > 0 (metres per tile)');
      if (p.textureStrength != null && !(p.textureStrength >= 0)) throw new Error('add_material.textureStrength must be >= 0');
      for (const k of ['furLength', 'furWidth']) if (p[k] != null && !(p[k] > 0)) throw new Error(`add_material.${k} must be > 0`);
      for (const k of ['furContrast', 'furSheen']) if (p[k] != null && !(p[k] >= 0 && p[k] <= 1)) throw new Error(`add_material.${k} must be 0..1 (got ${p[k]})`);
      if (p.furDepth != null && !(p.furDepth >= 0)) throw new Error('add_material.furDepth must be >= 0 (metres)');
      if (p.grainScale != null && !(p.grainScale > 0)) throw new Error('add_material.grainScale must be > 0');
      if (p.featherSize != null && !(p.featherSize > 0)) throw new Error('add_material.featherSize must be > 0');
      if (p.featherContrast != null && !(p.featherContrast >= 0 && p.featherContrast <= 1)) throw new Error(`add_material.featherContrast must be 0..1 (got ${p.featherContrast})`);
      for (const k of ['grainContrast', 'wear']) if (p[k] != null && !(p[k] >= 0 && p[k] <= 1)) throw new Error(`add_material.${k} must be 0..1 (got ${p[k]})`);
      const m = { ...p }; delete m.op; delete m.name;
      if (m.grain === 'none') m.grain = false;
      state.materials[p.name] = m; // redefining a name replaces it (later ops win, like every replayed op)
      return { material: p.name };
    },
  },
  ...makeSkinOps(parseColor, { resolvePoint: (st, a) => resolvePoint(st, a), MATERIAL_PRESETS }),
  assign_material: {
    group: 'materials',
    summary: 'Give a material (and/or metal/rough/emissive/glow) to many shapes and solids at once: by id/name pattern (* and ? wildcards) and/or by colour (both = must match both).',
    params: {
      ids: { type: 'strings', desc: 'Shape ids / solid names or patterns, e.g. ["flesh:leg*", "plate_*", "axehead"].' },
      color: { type: 'color', desc: 'SELECTS: match every shape/solid of this colour (e.g. "iron", "#29d8ff"). It does not recolour: to change a colour use edit_solid / edit_shape {set: {color}}.' },
      ...matParams,
    },
    example: { op: 'assign_material', color: 'iron', material: 'brushed' },
    apply(state, p) {
      if (!p.ids && p.color == null) throw new Error('assign_material needs ids and/or color to pick what to change');
      checkMaterialFields(state, p, parseColor);
      const set = Object.fromEntries(MATERIAL_FIELDS.filter((k) => p[k] != null).map((k) => [k, p[k]]));
      if (!Object.keys(set).length) throw new Error('assign_material needs material and/or metal/rough/emissive/glow');
      const pats = (p.ids || []).map((g) => new RegExp('^' + g.split('').map((ch) => (ch === '*' ? '.*' : ch === '?' ? '.' : ch.replace(/[.+^${}()|[\]\\/]/g, '\\$&'))).join('') + '$'));
      const hex = (c) => parseColor(c).map((x) => Math.round(x * 255)).join(',');
      const want = p.color != null ? hex(p.color) : null;
      const match = (id, color) => (!pats.length || pats.some((r) => r.test(id))) && (want == null || (color != null && hex(color) === want));
      let shapes = 0, solids = 0;
      for (const s of state.shapes) if ((s.mode || 'add') !== 'subtract' && s.mode !== 'intersect' && match(s.id, s.color)) { Object.assign(s, set); shapes++; }
      for (const s of state.solids) if (match(s.name, s.color)) { Object.assign(s, set); solids++; }
      if (!shapes && !solids) {
        const colors = [...new Set([...state.shapes, ...state.solids].map((s) => s.color).filter((c) => c != null))];
        // the ids matched, and the colour (a filter, not a new colour) emptied it: the usual mistake is a recolour (RF-087)
        const byId = pats.length && p.color != null ? [...state.shapes.filter((s) => (s.mode || 'add') !== 'subtract' && s.mode !== 'intersect').map((s) => [s.id, s.color, 'shape']), ...state.solids.map((s) => [s.name, s.color, 'solid'])].filter(([id]) => pats.some((r) => r.test(id))) : [];
        if (byId.length) throw new Error(`assign_material matched nothing: color SELECTS parts (both ids and color must match), and none of ${byId.slice(0, 6).map(([id, c]) => `${id} (${c ?? 'no colour'})`).join(', ')}${byId.length > 6 ? ' ...' : ''} is ${p.color}. To give them the material drop color; to recolour them use ${byId[0][2] === 'solid' ? `edit_solid {name:'${byId[0][0]}', set:{color:'${p.color}'}}` : `edit_shape {id:'${byId[0][0]}', set:{color:'${p.color}'}}`}.`);
        throw new Error(`assign_material matched nothing. Ids look like: ${[...state.shapes.map((s) => s.id), ...state.solids.map((s) => s.name)].slice(0, 20).join(', ')}; colours in use: ${colors.join(', ')}`);
      }
      return { shapes, solids };
    },
  },
  settings: {
    group: 'build',
    summary: 'Build settings: mesh detail, triangle budget, skinning options, textures.',
    params: {
      textures: { type: 'enum', enum: ['vertex', 'uv', 'bake'], desc: "GLB surface: vertex = vertex colours + one material per surface type (default, small, fast); uv = the same plus a UV atlas (TEXCOORD_0) for painting textures yourself; bake = UV atlas + baked textures (base colour, metal/rough + ambient occlusion, emissive) in ONE material: works in every engine, including ones that ignore vertex colours." },
      textureSize: { type: 'number', desc: 'Baked texture size in pixels (default 1024; 512-4096).' },
      textureFormat: { type: 'enum', enum: ['png', 'jpeg'], desc: "Baked textures in the GLB: png (exact, the default) or jpeg (about a third to a fifth of the size, no visible difference; every engine reads it). Only the file changes. export_glb {textureFormat} sets it for one file." },
      textureQuality: { type: 'number', desc: 'jpeg quality 30..100 (default 88).' },
      ao: { type: 'number', desc: 'Baked ambient-occlusion strength 0..1 (default 1; 0 = none). bake only. add_material {ao} sets it per material.' },
      aoSplit: { type: 'bool', desc: "bake only: parts on bones that move apart (a wheel and its body, a door and its frame, a jaw and the head) cast no baked AO on each other, so a moving part does not carry the other's shadow with it. A new settings op with textures 'bake' gets aoSplit true; false/missing = AO from every part (older docs)." },
      normalMap: { type: 'bool', desc: 'bake only: also bake a detail normal map (default true): the fine relief of the SDF that the mesh is too coarse to hold (seams, cords, facial detail, fur lumps) plus material bump. false = none.' },
      normalSize: { type: 'number', desc: 'Normal map size in pixels (default textureSize; lower = faster bake).' },
      fur: { type: 'bool', desc: 'false = no fur strands, feathers, scales or sheen on any material in this doc (default true: materials with fur, feathers or scales, like the fur, plumage and scaly presets, get them in baked exports).' },
      finish: { type: 'bool', desc: 'false = no wood grain, brushing or wear on any material in this doc (default true: materials with grain or wear, like the wood, brushed, worn_metal and chipped_paint presets, get them in baked exports).' },
      paintTexture: { type: 'string', desc: "bake only: a painted texture (import_paint / cli paint) that replaces the baked base colour. It was painted over the paint template (paint_template / cli template), so the GLB uses that template's upright atlas and size. Baked metal/rough, AO, emissive and normal maps stay. '' = back to the baked colours." },
      paintMix: { type: 'number', desc: 'How much of the painted texture to use over the baked base colour, 0..1 (default 1 = all paint).' },
      vertices: { type: 'enum', enum: ['keep', 'weld', 'flat'], desc: "GLB vertex packing. keep (default) = every triangle has its own corners. weld = merge identical vertices (looks the same, ~20% smaller). flat = also drop normals from faceted parts (solids, buildings, props) so their corners merge too; glTF viewers then compute flat normals themselves (three.js does): looks the same, files ~4-5x smaller. Smooth flesh, blend-shape and baked parts keep their normals." },
      rig: { type: 'enum', enum: ['skinned', 'rigid', 'static'], desc: "How the GLB carries the rig. skinned (default) = one skin, every vertex weighted. rigid = each part that rides ONE bone becomes a plain mesh under that bone (no skinning; per-part culling; clips play the same; smooth flesh stays skinned; LOD levels go to the _LOD files only). static = the bind pose baked in: no bones, no clips, no blend shapes (set dressing, a far LOD, something that only takes up space). export_glb {rig} overrides it for one file." },
      mergeSolids: { type: 'bool', desc: 'true = every solid on one bone becomes ONE part (one mesh) named after the bone, its materials kept as primitives; plain concatenation, no boolean union, so no triangles are added. add_building / add_prop / add_vehicle set it. Check still tests each solid on its own for LODs (pieces), but overlaps between solids of one bone are no longer reported; coincident faces between them still are (z-fight-faces; settings.zfightFix recess fixes them).' },
      auditPieces: { type: 'bool', desc: 'With mergeByMaterial: the overlap and clash tests (check, mech_audit) look at the parts as they were before merging, so allow_overlap limits mean the same and merging only changes the file. Written for you on new ops.' },
      mergeByMaterial: { type: 'bool', desc: 'true = what a game engine wants: every part that rides ONE bone (solids, rigid flesh groups, marks on them) is merged per bone into one mesh with one primitive per material: draw calls = materials per bone, no boolean union (what gearfall src/assets.js did at load time, and what the union-merge in the bird building kits paid 2-4x triangles for). Skinned flesh that blends between bones and parts with blend shapes stay as they are. allow_overlap and mech_audit root / free written by solid name keep holding. Implies mergeSolids. Pairs with settings.rig "rigid".' },
      zfightFix: { type: 'enum', enum: ['recess', 'off'], desc: "recess = at build, wherever two solids share coincident faces that point the same way and differ in colour or material (they z-fight: flicker in a game), the solid with the smaller face there is moved 0.5 mm into itself on that face (a third one 1 mm), so the larger face wins; only those faces move, the solids stay closed. check's z-fight-faces names the pairs. add_building / add_prop / add_vehicle / add_rubble written by the tools now set it (their zfight param). off (default) = as built." },
      internalParts: { type: 'strings', desc: "Parts that are meant to move hidden inside other geometry (a crank in its engine block, a gear in a closed housing): * patterns over part, solid or bone names. check's hidden-mover skips them." },
      bakeKeep: { type: 'strings', desc: "bake only: material names whose parts stay their own vertex-colour material instead of going into the one baked material, e.g. ['team_signal'] or ['*_signal'] (* and ? wildcards) so a game can still tint a team-colour part. See-through materials (opacity) are always kept. Only parts made wholly of kept materials." },
      skipClips: { type: 'strings', desc: "Clips left out of the GLB by name, e.g. ['collapse'] (a building's destruction plays from the .chunks.json sidecar instead). export_glb {skipClips} overrides it for one file." },
      fps: { type: 'number', desc: 'Bake rate of every clip in the GLB that does not set its own (default 30).' },
      glowStrength: { type: 'bool', desc: "true = a glow above 1 keeps its hue in the GLB: the colour goes in emissiveFactor and the strength in KHR_materials_emissive_strength (three.js, Blender, Babylon, Godot 4 and Unity glTFast read it). Missing or false: the GLB clamps each channel at 1, so #27e0c8 x 1.3 exports #33ffff (saved docs keep that). The tools write glowStrength: true on every NEW settings op (unless the doc already sets it). vertex and uv textures only; a baked emissive texture still clamps at 1." },
      nodeVisibility: { type: 'bool', desc: 'true = parts that add_clip visible toggles also get KHR_node_visibility in the GLB (their rest state on each mesh node) and a STEP KHR_animation_pointer track of it in each clip that toggles them, so engines that read them (Babylon.js, Godot 4.4+/4.5+, UnityGLTF) cull the hidden part instead of drawing it at scale 0. The scale keys stay, so three.js and other engines play it the same. Default false.' },
      clipLayers: { type: 'object', desc: "Animation layers for clips by name: {Layer: ['clip', 'glob*']}, e.g. {Mechanical: ['door_*', 'ramp_*'], Lighting: ['lights_*']} (a clip's own add_clip layer wins). A game plays one clip per layer at a time and different layers together; the GLB lists them in scene.extras.animationLayers. check warns layer-clash when two layers that can play together key the same channel." },
      layersApart: { type: 'array', desc: "Layers that never play together, e.g. [['Structural', 'Mechanical']] (a collapse never runs with the doors): check's layer-clash leaves those pairs alone, and the GLB lists them in scene.extras.animationLayers.apart." },
      hideScale: { type: 'number', desc: "For engines that dislike singular matrices (Godot's 'det == 0' errors, NaN normals, zero-size colliders): export writes any scale under this value (a clip's zero-scale step that hides a part, a bone with rest 'hidden' at rest) as this value instead of 0, e.g. 1e-4 (at most 0.01). The part still vanishes (a 1 m part becomes a 0.1 mm speck at its bone's head). Bounds and culling are as with 0: a skinned mesh's bounds are its bind pose in most engines (three.js, Unity's imported bounds), so a part hidden by scale still counts in them either way, and an engine that measures the animated pose sees a speck at the bone head instead of a point. Only the GLB changes; check and render treat it as hidden. Default 0 (as keyed); check zero-scale (info) names the keys." },
      springs: { type: 'bool', desc: 'false = bake every clip without secondary motion (spring bones follow the animation rigidly). Default true.' },
      groupDetail: { type: 'object', desc: 'Per-group voxel size in metres, e.g. {fine: 0.002}: a group of tiny parts (antennae, feeders, fingers) gets a finer mesh without slowing the whole body. Merged with earlier groupDetail settings; null for a group removes it.' },
      groupBones: { type: 'object', desc: "The only bones a flesh group may follow, by group: {skull: ['neck2', 'head']} keeps an upper lip from being pulled along by the jaw under it. null removes one." },
      groupTexels: { type: 'object', desc: "textures 'bake': how much sharper a mesh group or solid is drawn than the rest, by name or pattern, e.g. {eyes: 4, head: 1.6, 'tooth*': 1.5}: a small part everybody looks at (an eye, a face) gets more of the texture. The rest gets a little less." },
      groupTris: { type: 'object', desc: 'Reserve a triangle budget for a group, e.g. {head: 8000}: a face needs more density than its share of maxTris by area gives it. The reservation comes OFF maxTris: every other group shares what is left, so it gets less (the build notes say how much); raise maxTris by as much to keep their share. Merged; null removes. The simplifier may not reach it on a fine voxel: check then warns (tri-cap) with the voxel that would; groupTrisHard makes it a cap. For ONE cap on the whole model use contract {budget: {tris: N}}.' },
      paintEdges: { type: 'any', desc: "true (every group) or a list of group names (['body', 'wing.L']: only those) = colour-aware meshing: after each group is simplified its triangles are cut along every paint shape's edge, so bands, bars and spots keep their outline in vertex colours however coarse the mesh is (a paint in the middle of a simplified panel otherwise all but vanishes or washes the whole panel). Costs the triangles the cuts add (check.geometry paintTris; capped at the group's own count). Default false: existing docs build the same triangles. A coarser detail does not remove these triangles: list only the groups whose paint must stay crisp, or use mark for a few identifying marks." },
      unfold: { type: 'bool', desc: "true = after simplifying, long triangles laid back over their neighbours (dark hairlines on cloth and other smooth flesh: check 'fold-over') are opened by flipping an edge, or else split (a few extra triangles). Default false: existing docs build the same triangles." },
      groupTrisHard: { type: 'bool', desc: 'true = each number in groupTris is a hard cap ON THAT GROUP: it caps no group that groupTris does not name, and never the whole model (that is contract {budget: {tris: N}}, which counts solids too). A group that cannot simplify down to it is meshed again on coarser voxels (x1.25 a step, best result kept) until it fits. Default false (groupTris is a reservation; an unmet one is a tri-cap warning). Thin rigid flesh (a blade, a fin, a panel) melts or breaks on a coarser voxel: make such parts smooth solids or mesh:\'solid\' lofts instead.' },
      hardSafe: { type: 'bool', desc: 'With groupTrisHard: stop coarsening a group at the last voxel that keeps 90% of its volume and its piece count (thin rigid flesh otherwise melts away or breaks in two), and say so in tri-cap. Written for you on new ops.' },
      detail: { type: 'number', desc: 'Voxel edge length in metres for flesh (default height/90). Smaller = finer, slower.' },
      settle: { type: 'any', desc: "true = after meshing, move the whole mesh up or down so its lowest bind point sits exactly on the ground (y = 0, or the contract's ground.y); a number = that height. The voxel grid puts the lowest point a few mm off the authored floor, and moving the model moves it non-linearly, so this ends trial-and-error offsets. Only the mesh moves (bones and clips stay), so every part sits that shift off its bone: a clip that turns a part moves it up to 2x the shift, one that scales a part by s moves it (s - 1) x the shift (the build warns, settle-drift); it corrects meshing error, so a shift over 2 voxels (min 2 cm) is refused with a note. Default off." },
      maxTris: { type: 'number', desc: 'Triangle budget for the whole flesh (simplified to fit). Default 12000.' },
      style: { type: 'enum', enum: ['smooth', 'faceted'], desc: "smooth (default) = flesh is voxel-meshed and heat-weighted. faceted = ULTRA LOW POLY (~300-800 tris, crowd-ready): every flesh add-shape becomes a convex hull of a few rings sampled from its own surface, rigid on its bone (each vertex weight 1 on one bone), sized to settings.budget; no voxels, no blended skin, builds in well under a second. Limb ends are pushed past their joints so bends never open a gap, and overlaps between neighbouring bones' parts are allowed automatically. Solids stay as they are (add_solid {kind:'hull', sections} writes faceted parts by hand). Subtract and shell shapes are left out (check: facet-skipped); paint colours whole faces. A shape's facet {sides, rings} sets its own detail, facet:false drops it. check reports triangles per part against the budget (lowpoly). guide {topic:'lowpoly'}." },
      budget: { type: 'number', desc: 'Triangle target for the whole model (default 600 with style faceted). Faceted flesh is sized to fit what the solids leave; check reports per-part triangles against it and warns (lowpoly-budget) when the model is over, in any style.' },
      facet: { type: 'number', desc: 'style faceted: a fixed facet length in metres instead of solving one from the budget (the same look across a set of models of different sizes).' },
      overlapNeighbours: { type: 'bool', desc: "Allow overlaps between rigid parts on neighbouring bones (a bone and its nearest ancestor with geometry; the next one up when they already overlap at rest) without allow_overlap for each pair: the joint overlaps a low-poly rig is built on. Default true with style faceted, else false. check lists the pairs it allowed (autoOverlaps)." },
      single: { type: 'bool', desc: 'Crowd export: the GLB holds ONE skinned mesh (one primitive for everything lit by vertex colour, one for glowing parts, one per material with textures, so a baked model keeps its look) instead of a mesh per part: one draw call per agent. export_glb {single} overrides it for one file. Pairs with tint.' },
      tint: { type: 'object', desc: 'Crowd export: {materialName: channel 1-4}: a _TINT vertex attribute (0 = keep the colour, 1-4 = a recolourable channel) so a crowd shader can vary colours per instance, e.g. {fa_shirt: 1, fa_pants: 2}. Written with single (or on every part without it).' },
      smoothWeights: { type: 'number', desc: 'Weight smoothing passes (default 3).' },
      smoothChains: { type: 'bool', desc: 'A neck, tail, trunk or tentacle fleshed one capsule per bone (2+ bones in a row, same colour) is meshed as ONE smooth curve through the joints instead of a string of balls. The shapes stay as they are (edit_shape works). On for new starter bodies and species birds (new_skeleton smooth); not used by style faceted.' },
      chainRings: { type: 'number', desc: 'A curved loft through a chain\'s joints (via + bones: a neck, a tail) gets at least this many rings of vertices along each bone after simplifying (default 2; 0 = off), so it bends smoothly at the joints instead of creasing across long triangles.' },
      maxInfluences: { type: 'number', desc: 'Bones per vertex (default 4, glTF/most engines).' },
      minWeight: { type: 'number', desc: 'Drop influences below this weight before normalising (default 0.01).' },
      reach: { type: 'number', desc: "How far a bone's weight may spread, in multiples of its own flesh radius (default 3.5; 0 = unlimited). Lower it if a limb drags skin far across the body; raise it if joints crease too sharply." },
      flexTogether: { type: 'array', desc: "check's flex test: bones that only ever move together, flexed as one group (each by its own motion at once) instead of one at a time. Each entry is a pattern ('finger_*.L': one group) or a list of names / patterns (['ear_tip.L', 'ear_helper.L']): the fingers of a wing membrane, a fan of feathers, a helper bone with no joint that rides another. Follower joints (set_joint follow) are never flexed alone anyway. Changes only the check, not the build." },
      ownership: { type: 'number', desc: 'How strongly skin that one shape clearly owns sticks to that shape\'s bone (heat-weight multiplier, default 3; 1 = plain heat diffusion). Raise (5-10) for fat bodies where limb weight diffuses across the torso (check reports weight-leak / far-away stretch).' },
    },
    apply(state, p) {
      for (const k of Object.keys(p)) {
        if (k === 'op' || p[k] == null) continue;
        if (k === 'textureQuality' && !(p[k] >= 30 && p[k] <= 100)) throw new Error('settings.textureQuality: 30 to 100');
        if (k === 'groupDetail') { // merge, so a template's {fine: ...} survives a later {hair: ...}
          const gd = { ...(state.settings.groupDetail || {}) };
          for (const [g, v] of Object.entries(p.groupDetail)) { if (v == null) delete gd[g]; else if (!(v > 0)) throw new Error(`groupDetail.${g} must be a positive voxel size in metres`); else gd[g] = v; }
          state.settings.groupDetail = gd;
        } else if (k === 'groupBones') { // (joined, as groupTris)
          const gb = { ...(state.settings.groupBones || {}) };
          for (const [g, v] of Object.entries(p.groupBones)) { if (v == null) { delete gb[g]; continue; } if (!Array.isArray(v) || !v.length) throw new Error(`groupBones.${g}: a list of bone names, or null`); for (const b of v) req(state, b); gb[g] = v; }
          state.settings.groupBones = gb;
        } else if (k === 'groupTexels') { // (joined, as groupTris)
          const gx = { ...(state.settings.groupTexels || {}) };
          for (const [g, v] of Object.entries(p.groupTexels)) { if (v == null) delete gx[g]; else if (!(v >= 0.1 && v <= 16)) throw new Error(`groupTexels.${g} is how many times sharper than the rest, 0.1 to 16 (got ${v})`); else gx[g] = v; }
          state.settings.groupTexels = gx;
        } else if (k === 'groupTris') {
          const gt = { ...(state.settings.groupTris || {}) };
          for (const [g, v] of Object.entries(p.groupTris)) { if (v == null) delete gt[g]; else if (!(v >= 50)) throw new Error(`groupTris.${g} must be a triangle count (>= 50)`); else gt[g] = Math.round(v); }
          state.settings.groupTris = gt;
        } else if (k === 'budget' || k === 'facet') {
          if (!(p[k] > 0)) throw new Error(k === 'budget' ? 'settings.budget: a triangle count (> 0), e.g. 600' : 'settings.facet: a facet length in metres (> 0)');
          state.settings[k] = p[k];
        } else if (k === 'tint') {
          for (const [m, c] of Object.entries(p.tint)) if (!(Number.isInteger(c) && c >= 0 && c <= 255)) throw new Error(`settings.tint.${m}: a channel number 1-4 (0 = keep the colour), got ${JSON.stringify(c)}`);
          state.settings.tint = { ...p.tint };
        } else if (k === 'paintEdges') {
          if (p.paintEdges !== true && p.paintEdges !== false && !(Array.isArray(p.paintEdges) && p.paintEdges.every((g) => typeof g === 'string')))
            throw new Error(`settings.paintEdges: true (every group), false, or a list of group names such as ['body'] (got ${JSON.stringify(p.paintEdges)})`);
          state.settings.paintEdges = Array.isArray(p.paintEdges) ? [...p.paintEdges] : p.paintEdges;
        } else if (k === 'clipLayers' || k === 'layersApart') {
          state.settings[k] = checkLayerSettings(k, p[k]);
        } else if (k === 'settle') {
          if (p.settle !== true && p.settle !== false && !Number.isFinite(p.settle)) throw new Error('settle: true (lowest point on the ground), a height in metres, or false');
          state.settings.settle = p.settle;
        } else if (k === 'hideScale') {
          if (!(typeof p.hideScale === 'number' && p.hideScale >= 0 && p.hideScale <= 0.01)) throw new Error(`settings.hideScale: a scale in [0, 0.01] that zero-scale keys are written as, e.g. 1e-4 (0 = as keyed), got ${JSON.stringify(p.hideScale)}`);
          state.settings.hideScale = p.hideScale;
        } else state.settings[k] = p[k];
      }
    },
  },
  weight_edit: {
    group: 'rig',
    summary: "Fix skinning in a sphere region (or a box: box [x,y,z]; falloff:'hard' = full strength inside; parts:[...] limits it to some parts): pull weight toward a bone (add), away from it (remove), or smooth. Applied after auto-weights. mode 'release' (no region) takes a bone out of skinning: flesh no longer takes weight from it by being near (a bone that only carries solids: an axle, a crest, a hat; an effect bone), so moving it no longer stretches the skin.",
    params: {
      bone: { type: 'string', desc: 'Bone to add/remove (not needed for smooth).' },
      center: P.point('Region centre.'),
      radius: { type: 'number', desc: 'Region radius (soft falloff unless falloff:\'hard\'). Required except for release, or give box.' },
      box: { type: 'vec3', desc: "A box region instead of the sphere: full size [x, y, z] in metres around center (e.g. a flat slab [0.4, 0.02, 0.3] along a wing membrane). Mirrors with center." },
      falloff: { type: 'enum', enum: ['soft', 'hard'], default: 'soft', desc: "soft: strength fades to 0 at the region's edge; hard: full amount everywhere inside (for 'this bone drives nothing here': mode remove, amount 1, falloff hard)." },
      parts: { type: 'strings', desc: "Only these parts (flesh group or skinned solid names, * and ? wildcards, e.g. ['wing*']): the region leaves every other part's weights alone. mirror:true mirrors the names (.L -> .R)." },
      amount: { type: 'number', default: 0.5, desc: '0..1 strength.' },
      mode: { type: 'enum', enum: ['add', 'remove', 'smooth', 'release'], default: 'add', desc: "Edit mode. release: the bone takes no skin by being near (only shapes that name it), everywhere; needs only bone." },
      mirror: P.mirror,
    },
    example: { op: 'weight_edit', mode: 'smooth', center: 'lowerArm.L.head', radius: 0.08, amount: 0.8, mirror: true },
    apply: withMirror((state, p) => {
      if (p.bone) req(state, p.bone);
      if (p.mode !== 'smooth' && !p.bone) throw new Error(`weight_edit ${p.mode} needs bone`);
      if (p.mode === 'release') { state.bones.find((b) => b.name === p.bone).noSkin = true; return; }
      if (p.box != null && !(Array.isArray(p.box) && p.box.length === 3 && p.box.every((x) => Number.isFinite(x) && x > 0))) throw new Error(`weight_edit box: the full size [x, y, z] in metres of a box around center, each > 0 (got ${JSON.stringify(p.box)})`);
      if (p.center == null || !(p.radius > 0 || p.box)) throw new Error(`weight_edit ${p.mode} needs center and radius (a sphere region) or center and box [x, y, z] (a box region)`);
      if (p.falloff != null && p.falloff !== 'soft' && p.falloff !== 'hard') throw new Error(`weight_edit falloff: 'soft' (fades to the edge, the default) or 'hard' (full amount inside), got '${p.falloff}'`);
      if (p.parts != null) {
        const pats = [p.parts].flat(), names = [...partNames(state)];
        const re = (s) => new RegExp('^' + String(s).replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.') + '$');
        let miss = pats.filter((s) => !names.some((n) => re(s).test(n)));
        // (the mirrored copy of a filter on a group that has no mirrored twin, e.g. flesh mirrored into one group 'wing.L': keep the given names)
        if (miss.length === pats.length && p.mirror && pats.some((s) => mirrorName(s) !== s && names.some((n) => re(mirrorName(s)).test(n)))) { p = { ...p, parts: pats.map(mirrorName) }; miss = []; }
        if (miss.length === pats.length) throw new Error(`weight_edit parts: ${miss.map((s) => `'${s}'`).join(', ')} matches no part (parts: ${names.slice(0, 30).join(', ')}). Give flesh group or skinned solid names; * and ? are wildcards`);
      }
      checkRef(state, p.center);
      const e = { ...p }; delete e.mirror; delete e.op; if (e.parts != null) e.parts = [e.parts].flat();
      state.weightEdits.push(e);
    }),
  },

  add_clip: {
    group: 'animation',
    summary: 'Keyframed animation clip. Rotations are XYZ euler degrees about world-aligned axes at each joint (bind pose = all zeros). X pitch, Y twist, Z roll. A bone with a hinge/slide joint (set_joint) takes ONE number: degrees about its axis / metres along it. Move IK/aim targets with positions (absolute) or moves (offsets); IK, aim and pistons are solved per frame and baked.',
    params: {
      name: { type: 'string', required: true, desc: 'Clip name, e.g. "attack".' },
      duration: { type: 'number', desc: 'Seconds (required, unless onto gives it).' },
      onto: { type: 'string', desc: "Layer this clip's keyed tracks onto an existing clip (a gesture, a procedural walk, a gait_clip, a keyed clip): the result plays that clip with these tracks on top. A bone this clip keys follows these keys (they replace the base's track for that bone); every other bone plays the base; root keys add to the base's root; morphs and scales merge. A copy of the base is kept, so later edits to the base do not reach it. duration defaults to the base's. name may equal onto (layer in place)." },
      loop: { type: 'bool', desc: 'Looping clip (default true; a new op with onto a one-time clip stays one-time).' },
      keepLoop: { type: 'bool', desc: 'Take loop from the onto clip when loop is not given (the tools write it on new ops).' },
      dropOrphans: { type: 'bool', desc: 'A clip made again (same name, no onto) takes with it the hidden effect parts only the old one showed (the tools write it on new ops).' },
      keys: { type: 'object', default: {}, desc: '{ boneName: [[time, [rx,ry,rz]], ...], hingeBone: [[time, degrees], ...], slideBone: [[time, metres], ...] }' },
      holdRest: { type: 'bool', desc: "A clip that only holds the rest pose (a shut door, a lamp at its resting state) still writes channels for the bones it keys, so the GLB carries it and playing it brings them back. Without it such a clip has no channels and is left out of the GLB (the tools write it on new ops whose keys are all at rest)." },
      quats: { type: 'object', desc: '{ boneName: [[time, [x,y,z,w]], ...] } local rotations as unit quaternions (slerped; what import_clips writes for retargeted motion). Takes precedence over keys for the same bone.' },
      morphs: { type: 'object', desc: '{ morphName: [[time, weight 0..1], ...] } blend-shape weights (add_morph), e.g. blink: [[0,0],[0.1,1],[0.2,0]].' },
      materialSwap: { type: 'bool', desc: "With materials opacity tracks: also switch the solids made of that material off where the fade crosses 50% (and on again where it rises past it), as visible keys, so engines that skip KHR_animation_pointer (stock three.js, Unity glTFast, Unreal) still hide them: a pop there, the fade where pointers play. Solids on a bone only; a key the op's own visible gives wins." },
      materials: { type: 'object', desc: "Material tracks: { materialName: { emissiveStrength: [[t, k], ...], emissive: [[t, '#hex'], ...], opacity: [[t, 0..1], ...] } } fade a material's glow (k x its glow as built: 1 = as built, 0 = dark, 3 = three times), glow colour, or opacity (a fade out; the material exports in blend mode). Keys a preset or add_material name, on every part made of it (give a glowing piece its own add_material). Exported as KHR_animation_pointer: Babylon, Godot 4.4+, Blender 4.3+ and UnityGLTF play it, the Rig Forge viewer too; stock three.js, Unity glTFast and Unreal show the material at rest. For an on/off that every engine plays, use lights (a switchable solid) or visible, or add materialSwap:true to a fade." },
      moves: { type: 'object', desc: '{ boneName: [[time, [dx,dy,dz]], ...] } translation offsets from bind, in the parent frame (world for control bones).' },
      positions: { type: 'object', desc: '{ boneName: [[time, point], ...] } absolute world positions (points or joint refs, resolved at bind pose). For IK / aim target bones.' },
      scales: { type: 'object', desc: '{ boneName: [[time, s or [sx,sy,sz]], ...] } scale of a bone in its own frame: a drop swelling then vanishing (0), a bubble popping, a shoe squashing [1.2,0.7,1.1]. Its parts scale about the bone head (0 hides them; the GLB then holds a zero scale, a singular matrix: settings {hideScale: 1e-4} writes a speck instead for engines that mind). A bone with child bones needs scaleChildren:true (inflate / squash a whole body, the limbs carried along).' },
      scaleChildren: { type: 'bool', desc: 'Scales on a bone with child bones carry its children, as glTF does: their joints move with the scaled body and their parts scale too (puff up a whole pufferfish, squash a body on landing). Exact for a uniform scale; a squash on a body whose limbs turn shears them a little, as in any engine. The tools write it on new ops with scales.' },
      lights: { type: 'object', desc: '{ switchableSolidName: [[time, 1 on | 0 off], ...] }: each key switches the light at that moment (add_solid switchable:true). A clip with no key for it leaves it off. A switch, not a fade: a glow that pulses or dims, or a fade out, is materials.' },
      root: { type: 'array', desc: 'Optional root translation keys [[time, [dx,dy,dz]], ...] relative to bind: they move EVERY bone with no parent (the hips, and any add_bone left without one: a pile, a puddle), not just the hips. Bones made with add_control (and their children) or by an effect stay put.' },
      interp: { type: 'enum', enum: ['linear', 'ease', 'smooth'], default: 'linear', desc: 'linear (Euler keys interpolate per channel, as typed: 170 -> -170 turns 340 degrees through 0, so keep keys continuous, 170 -> 190; quats keys slerp); ease = stop-and-go, zero speed at every key (robotic moves); smooth = monotone cubic through the keys (no overshoot, smooth speed).' },
      ik: { type: 'bool', default: true, desc: 'false = pure FK clip: IK and aim constraints are off, so keyed hinge angles on IK chain bones play as keyed (pistons still follow). With onto it needs layerIk:true (the tools write it), else the base clip\'s IK still solves.' },
      layerIk: { type: 'bool', desc: 'With onto: ik:false on this op turns IK off in the layered clip too (add_ik legs stop overriding a procedural walk). Without it the layered clip solves as its base does, as older docs played. The tools write it on new ops with onto and ik:false.' },
      fps: { type: 'number', desc: 'Bake rate of this clip in the GLB (default settings.fps, else 30). A fast move (a recoil in 0.05 s, a catapult stroke) plays up to centimetres off the solve between 30 fps keys: give that clip 60 or 120.' },
      disable: { type: 'strings', desc: 'Constraint names (add_ik / add_aim / add_track) switched off in this clip only, the rest keep solving: a turret that plays keyed moves in one clip and tracks a target in another, on a vehicle whose suspension IK stays on.' },
      springs: { type: 'any', desc: "Secondary motion (add_spring) in this clip: true (default) = every spring bone; false = none (spring bones follow the keys rigidly); 'moved' = only spring bones this clip moves (keyed, or carried by a bone that moves), so an overlay one-shot (a roar keying the upper body, layered by the game over the walk) bakes no tail channels from spring gravity. To set it on a clip another op made: add_clip {name, onto: name, springs}." },
      visible: { type: 'object', desc: "Visibility tracks: { solidNameOrGlob: [[time, true|false], ...] }, e.g. {hatch: [[0, true], [0.4, false]], 'flash_*': [[0, false], [0.05, true], [0.1, false]]}: each key switches the parts on or off at that moment (no fade). The op makes the hidden bone this needs (vis_<name>, a child of the part's bone that only these parts ride, out of skinning), moves the solids onto it and keys its scale (STEP: 1 shown, 0 gone), so every engine plays it. A later clip toggling the same parts reuses that bone. Rigid solids only (flesh: use a morph). settings {nodeVisibility: true} also writes KHR_node_visibility tracks." },
      visibleRest: { type: 'enum', enum: ['hidden', 'shown'], desc: "With visible: how the parts look at bind and in clips that do not toggle them. Default: hidden when the track starts false (a flash or debris that appears), shown when it starts true (a panel that drops away)." },
      layer: { type: 'string', desc: "Animation layer, e.g. 'Mechanical', 'Lighting', 'Environmental', 'Structural': a game plays one clip of a layer at a time, and clips of different layers together (the GLB lists them in scene.extras.animationLayers and each animation's extras.layer). check warns layer-clash when two layers that can play together key the same bone or material channel. Clips other ops made: settings {clipLayers: {Lighting: ['lights_*']}}; layers that never play together: settings {layersApart: [['Structural', 'Mechanical']]}." },
    },
    example: { op: 'add_clip', name: 'nod', duration: 1, keys: { head: [[0, [0, 0, 0]], [0.5, [20, 0, 0]], [1, [0, 0, 0]]] } },
    apply(state, p) {
      let base = null;
      if (p.onto != null) {
        base = state.clips.find((c) => c.name === p.onto);
        if (!base) { const h = closestName(p.onto, state.clips.map((c) => c.name)); throw new Error(`add_clip.onto: no clip '${p.onto}'${h ? `; did you mean '${h}'?` : `. Clips: ${state.clips.map((c) => c.name).join(', ') || '(none)'}`}`); }
        base = structuredClone(base);
        if (p.duration == null) p.duration = base.duration ?? clipSampler(base, state.bones).duration;
      }
      p.loop ??= p.keepLoop && base ? base.loop !== false : true;
      if (!(p.duration > 0)) throw new Error(`add_clip: duration must be > 0 (seconds)${p.onto ? '' : '; it is required, unless onto names a clip to layer onto (which gives it)'}`);
      for (const [name, keys] of Object.entries(p.lights || {})) {
        const lit = state.solids.find((s) => s.name === name)?.lamp?.bone, have = state.solids.filter((s) => s.lamp).map((s) => s.name);
        if (!lit) throw new Error(`add_clip.lights: no switchable solid '${name}'${have.length ? `. Switchable: ${have.join(', ')}` : ': make the light with add_solid switchable:true (or set_ops it onto the add_solid that made it)'}`);
        if (!Array.isArray(keys) || !keys.length || keys.some((k, i) => !Array.isArray(k) || k.length !== 2 || !Number.isFinite(k[0]) || ![0, 1, true, false].includes(k[1]) || (i && k[0] < keys[i - 1][0]))) throw new Error(`add_clip.lights.${name}: [[time, 1 or 0], ...] with increasing times`);
        // a switch, not a fade: what it was is held until just before the change (the copy covers the dark part at 1.02)
        const out = [];
        keys.forEach(([t, v], i) => { const s = v ? 1.02 : 0, was = i ? (keys[i - 1][1] ? 1.02 : 0) : s; if (i && was !== s && t - keys[i - 1][0] > 0.002) out.push([t - 0.001, was]); out.push([t, s]); });
        p.scales = { ...(p.scales || {}), [lit]: out };
      }
      if (p.layer != null && (typeof p.layer !== 'string' || !p.layer.trim())) throw new Error(`add_clip.layer: a layer name such as 'Mechanical' or 'Lighting', got ${JSON.stringify(p.layer)}`);
      if (p.visibleRest != null && p.visible == null) throw new Error('add_clip.visibleRest goes with visible (the visibility tracks it sets the rest state of)');
      const swap = p.materialSwap ? materialSwapKeys(state, p, { presets: MATERIAL_PRESETS, parseColor, closestName }) : null; // (E-07 fallback: fades also switch their solids)
      if (swap) p = { ...p, visible: swap.visible };
      const vis = p.visible != null ? applyVisible(state, p) : null; // (E-06: makes the vis bones, writes their STEP scales)
      const { positions, warnings } = checkClipKeys(state, p, 'add_clip');
      if (base && p.ik === false && !p.layerIk) warnings.push(`add_clip '${p.name}': ik:false does nothing on a clip layered onto '${p.onto}' without layerIk:true (the base's IK still solves): add layerIk:true to play it as FK`);
      for (const [mn, keys] of Object.entries(p.morphs || {})) {
        if (!(state.morphs || []).some((m) => m.name === mn)) { const h = closestName(mn, (state.morphs || []).map((m) => m.name)); throw new Error(`add_clip.morphs: no morph '${mn}'${h ? `; did you mean '${h}'?` : ''} (add_morph first)`); }
        if (!Array.isArray(keys) || !keys.length || keys.some((k, i) => !Array.isArray(k) || k.length !== 2 || !Number.isFinite(k[0]) || !Number.isFinite(k[1]) || (i && k[0] < keys[i - 1][0]))) throw new Error(`add_clip.morphs.${mn}: needs [[time, weight], ...] with increasing times`);
      }
      const mats = clipMaterialsParam(state, p.materials, { presets: MATERIAL_PRESETS, parseColor, closestName }); // (E-07, core/mattrack.js)
      if (p.disable) {
        const known = state.bones.flatMap((b) => [b.ik?.name, b.aim?.name, b.track?.name]).filter(Boolean);
        for (const n of p.disable) if (!known.includes(n)) { const h = closestName(n, known); throw new Error(`add_clip.disable: no constraint '${n}'${h ? `; did you mean '${h}'?` : `. Constraints: ${known.slice(0, 30).join(', ') || '(none)'}`}`); }
      }
      const old = state.clips.find((c) => c.name === p.name);
      state.clips = state.clips.filter((c) => c.name !== p.name);
      const clip = { name: p.name, duration: p.duration, loop: p.loop, keys: p.keys, root: p.root || null, ...(p.disable?.length ? { disable: p.disable } : {}), ...(p.quats ? { quats: p.quats } : {}), ...(p.morphs ? { morphs: p.morphs } : {}), ...(p.moves ? { moves: p.moves } : {}), ...(p.scales ? { scales: Object.fromEntries(Object.entries(p.scales).map(([b, ks]) => [b, ks.map(([t, v]) => [t, typeof v === 'number' ? [v, v, v] : v])])) } : {}), ...(positions ? { positions } : {}), ...(p.interp !== 'linear' ? { interp: p.interp } : {}), ...(p.ik === false ? { ik: false } : {}), ...(p.ik === false && base && p.layerIk ? { ikOwn: true } : {}), ...(p.fps != null ? { fps: p.fps } : {}), ...(p.scaleChildren && p.scales ? { scaleChildren: true } : {}), ...(mats ? { materials: mats } : {}) };
      if (p.fps != null && !(p.fps >= 1 && p.fps <= 240)) throw new Error(`add_clip.fps: 1 to 240, got ${p.fps}`);
      if (p.springs != null && ![true, false, 'moved'].includes(p.springs)) throw new Error(`add_clip.springs: true, false or 'moved', got ${JSON.stringify(p.springs)}`);
      const sm = p.springs ?? base?.springs; // (layering onto a clip keeps its springs setting)
      if (sm === false || sm === 'moved') clip.springs = sm;
      if (base) clip.layerOn = base;
      if (p.holdRest || base?.holdRest) clip.holdRest = true;
      const layer = p.layer ?? (base && p.name === p.onto ? base.layer : undefined); // (layering in place keeps the layer)
      if (layer != null) clip.layer = layer;
      state.clips.push(clip);
      const removed = p.dropOrphans && old && !base ? dropOrphans(state, old) : [];
      // what the solver did (IK misses, joint-limit clamps) - only on rigs that have joints or constraints
      const rep = state.bones.some((b) => b.joint || b.ik || b.aim) ? clipReport(state, clip) : null;
      const gone = removed.length ? { removed: `${removed.length} effect bones and their parts that only the old '${p.name}' showed (${removed.slice(0, 4).join(', ')}${removed.length > 4 ? ', ...' : ''}): gesture them again if the new clip wants them` } : null;
      const shown = vis ? { visible: vis } : null;
      return warnings.length || rep || gone || shown ? { ...(rep || {}), ...(gone || {}), ...(shown || {}), ...(warnings.length ? { warn: warnings } : {}) } : null;
    },
  },
  procedural_clip: {
    group: 'animation',
    summary: 'Generate a standard clip from the skeleton template: idle, walk, run, wave (humanoid), trot (quadruped), wag (any tail_ chain), slither (serpent spine), swim (fish), flap (wing_1..3; spread:"auto" opens wings modelled folded before they beat), undulate (tentacles), scuttle (arthropod legs, FK; for planted feet use ik + gait_clip).',
    params: {
      name: { type: 'string', desc: 'Clip name (default = kind).' },
      kind: { type: 'enum', enum: ['idle', 'walk', 'run', 'wave', 'trot', 'wag', 'slither', 'swim', 'flap', 'undulate', 'scuttle', 'stroll', 'turn'], required: true, desc: 'Clip kind. stroll (slow walk) and turn (stepping on the spot) are for add_person bodies.' },
      way: { type: 'enum', enum: Object.keys(PERSON_WAYS), desc: 'add_person bodies: how this clip is walked, when not the person\'s own way.' },
      speed: { type: 'number', default: 1, desc: 'Tempo multiplier.' },
      amount: { type: 'number', default: 1, desc: 'Motion amplitude multiplier.' },
      armsDown: { type: 'number', desc: 'idle / walk / run / wave: degrees the upper arms drop from the bind pose (default 40). Give 0 when they are drawn where they should stay: arms already hanging (armAngle over 50, which 40 more drives into the trunk) or a staff held upright.' },
      planted: { type: 'bool', desc: 'Feet stay where they are put: a QUADRUPED walk / trot / run / idle solves all four legs so paws never slide (without it the legs only swing, and the animal reads as sliding backwards); a biped idle keeps its feet on the floor. New clips made through the MCP tool get it.' },
      ik: { type: 'bool', default: true, desc: 'false = IK/aim constraints off for this clip (with IK legs on, they hold the feet on their targets and override the leg swing of the walk; use gait_clip for IK walks).' },
      spread: { type: 'string', desc: "flap: open the wings first and beat about the open pose, so wings modelled FOLDED (along the flank) do not swing down over it. 'auto' = wing_1..3 straight out to the side, a little up; or the name of an add_pose (joints or clip) with the wings open." },
    },
    apply(state, p) {
      if (p.spread != null) {
        if (p.kind !== 'flap') throw new Error(`procedural_clip.spread is for kind 'flap' (it opens folded wings before they beat), not '${p.kind}'`);
        if (!state.bones.some((b) => /^wing_1\.[LR]$/.test(b.name))) throw new Error('procedural_clip.spread: no wing_1.L / wing_1.R bones (the bird and wing templates make wing_1..3)');
        if (p.spread !== 'auto' && !state.poses[p.spread]) { const h = closestName(String(p.spread), Object.keys(state.poses)); throw new Error(`procedural_clip.spread: 'auto' or a pose name; no pose '${p.spread}'${h ? `; did you mean '${h}'?` : ''} (add_pose {name, joints:{'wing_1.L': [...], ...}} with the wings open, or use 'auto')`); }
      }
      if (state.person?.motion === 2 && PERSON_MOVES.includes(p.kind)) { const c = motionClip(state, p); state.clips = [...state.clips.filter((x) => x.name !== c.name), c]; return { clip: c.name, way: c.way, ...(c.ground.stride ? { metresPerCycle: c.ground.stride, metresPerSecond: c.ground.speed, note: 'move the model forward at metresPerSecond and the feet neither slide nor stick' } : {}) }; }
      if (p.way || p.kind === 'stroll' || p.kind === 'turn') throw new Error(`procedural_clip: ${p.way ? 'way' : `'${p.kind}'`} is for add_person bodies with motion: 2`);
      const missing = proceduralCoverage(state, p.kind); // throws if the skeleton has none of the bones this kind moves
      state.clips = state.clips.filter((c) => c.name !== (p.name || p.kind));
      state.clips.push({ name: p.name || p.kind, procedural: p.kind, speed: p.speed, amount: p.amount, loop: true, ...(p.planted ? { planted: true } : {}), ...(p.armsDown != null ? { armsDown: p.armsDown } : {}), ...(p.ik === false ? { ik: false } : {}), ...(p.spread != null ? { spread: p.spread === 'auto' ? 'auto' : 'pose', ...(p.spread !== 'auto' ? { spreadPose: spreadPose(state.bones, state.clips, state.poses[p.spread]) } : {}) } : {}) });
      return missing;
    },
  },
  remove_clip: {
    group: 'animation', summary: 'Delete a clip.',
    params: { name: { type: 'string', required: true, desc: 'Clip name.' } },
    apply(state, p) { state.clips = state.clips.filter((c) => c.name !== p.name); },
  },
  // beat_clip (core/beats.js) is added below the object too (same import cycle)
  // gesture (core/gestures/) is added below the object: the two modules import each other
  ...MECH_OPS, // set_joint, add_control, add_ik, add_aim, add_piston, gait_clip (core/mech.js)
  ...SPRING_OPS, // add_spring, remove_spring (core/springs.js)
  ...MORPH_OPS, // add_morph, remove_morph (core/morphs.js)
  ...COLLIDER_OPS, // add_colliders, remove_colliders (core/colliders.js)
  ...SOCKET_OPS, // add_socket, remove_socket, template_sockets (core/sockets.js)
  ...LOD_OPS, // add_lods, remove_lods (core/lod.js)
  ...HAND_OPS, // add_hand, hand_clip (core/hands.js)
  ...PEOPLE_OPS, // add_person (core/people/)
  ...HEAD_OPS, // add_head (core/heads.js)
  ...makeCreatureHeadOps((state, op) => OPS[op.op].apply(state, validate(op.op, op)), (c) => parseColor(c)), // add_creature_head (core/creaturehead.js)
  ...makeMembraneOps((state, op) => OPS[op.op].apply(state, validate(op.op, op)), (c) => parseColor(c), { mirrorName, MATERIAL_FIELDS }), // add_membrane (core/membrane.js)
  ...makeCloudOps((c) => parseColor(c), { mirrorName }), // add_cloud (core/clouds.js)
  ...makeInsideOps((c) => parseColor(c), { resolvePoint }), // add_insides, glow_clip (core/insides.js)
  ...makeAirborneOps({ resolvePoint, densityOf }), // airborne_clip (core/airborne.js)
  ...makeRopeOps((state, op) => OPS[op.op].apply(state, validate(op.op, op)), { resolvePoint, densityOf }), // add_rope, remove_rope (core/ropes.js)
  ...makeWingOps((state, op) => OPS[op.op].apply(state, validate(op.op, op)), (c) => parseColor(c), { mirrorName, MATERIAL_FIELDS, resolvePoint, sampler: clipSampler }), // add_feathered_wing, wing_clip (core/plumage.js)
  ...makeFaceOps((state, op) => OPS[op.op].apply(state, validate(op.op, op)), { sampler: clipSampler }), // add_expressions, face_clip (core/faces.js)
  ...INCLUDE_OPS, // include (core/include.js)
  ...makeCopyOps((c) => parseColor(c)), // copy_body (core/copybody.js)
  ...BUILDING_OPS, // add_building (core/building.js)
  ...DESTRUCT_OPS, // destruction_clip, destruction_set (core/destruct-ops.js)
  ...CITY_OPS, // add_rubble, add_prop, add_vehicle (core/city.js)
  ...CONTRACT_OPS, // contract (core/contract.js)
};
usePeopleColors(parseColor); usePeopleOps((state, op) => OPS[op.op].apply(state, validate(op.op, op)));
// whichever of ops.js / gestures/index.js finishes loading second adds the gesture op (an import cycle)
try { Object.assign(OPS, BEAT_OPS); } catch { /* beats.js is still loading: it adds itself */ }
try { Object.assign(OPS, GESTURE_OPS); } catch { /* gestures/index.js is still loading: it adds itself */ }

// ---------- validation ----------
export function validate(opName, raw) {
  const def = OPS[opName];
  if (!def) {
    const hint = closestName(opName, Object.keys(OPS));
    throw new Error(`unknown op '${opName}'` + (hint ? `; did you mean '${hint}'?` : `. Ops: ${Object.keys(OPS).join(', ')}`));
  }
  const p = { op: opName };
  // an unknown kind first: add_solid {kind:'torus', thickness} used to answer "unknown param 'thickness'"
  for (const [k, spec] of Object.entries(def.params)) if (spec.type === 'enum' && raw[k] !== undefined && !spec.enum.includes(raw[k])) {
    // set_joint {kind:'hinge'}: the value of another parameter ('did you mean lid?' sent people the wrong way)
    const other = Object.entries(def.params).find(([n, sp]) => n !== k && sp.type === 'enum' && sp.enum.includes(raw[k]))?.[0];
    if (other) throw new Error(`${opName}.${k}: '${raw[k]}' is a ${other}, so write {op:'${opName}', ${other}:'${raw[k]}'} and leave ${k} out (${k} is for ${spec.enum.join(' or ')})`);
    const hint = typeof raw[k] === 'string' ? spec.enum.find((e) => raw[k].length >= 2 && e.startsWith(raw[k].toLowerCase())) || closestName(raw[k], spec.enum) : null;
    throw new Error(`${opName}.${k}: no ${k} '${raw[k]}'${hint ? ` (did you mean '${hint}'?)` : ''}: one of ${spec.enum.join('|')}`);
  }
  for (const k of Object.keys(raw)) {
    if (k === 'op') continue;
    if (def.open && !(k in def.params)) { p[k] = raw[k]; continue; } // checked by the op itself (gesture kinds)
    if (!(k in def.params)) {
      // edit_solid {name, center} / edit_shape {id, radius}: a field of the thing goes inside set (RF-088)
      const made = 'set' in def.params && { edit_solid: 'add_solid', edit_shape: 'add_shape', edit_mark: 'mark' }[opName];
      if (made && k in OPS[made].params) { const idk = 'name' in def.params ? 'name' : 'id'; throw new Error(`${opName}: '${k}' is a field to change, so it goes inside set: {op:'${opName}', ${idk}:${JSON.stringify(raw[idk] ?? '...')}, set:{${k}: ${JSON.stringify(raw[k])}}}. Top-level params: ${Object.keys(def.params).join(', ')}`); }
      const hint = k === 'bone' && 'name' in def.params && /\bbone/i.test(def.params.name.desc || '') ? 'name' : closestName(k, Object.keys(def.params)); // RF-073 remove_bone {bone} -> name
      throw new Error(`${opName}: unknown param '${k}'` + (hint ? `; did you mean '${hint}'?` : `. Params: ${Object.keys(def.params).join(', ')}`));
    }
  }
  for (const [k, spec] of Object.entries(def.params)) {
    let v = raw[k];
    if (v === undefined) {
      if (spec.required) throw new Error(`${opName}: missing required param '${k}' (${spec.desc})`);
      if (spec.default !== undefined) p[k] = structuredClone(spec.default);
      continue;
    }
    const bad = (want) => new Error(`${opName}.${k}: expected ${want}, got ${JSON.stringify(v)}`);
    switch (spec.type) {
      case 'number': if (typeof v !== 'number' || !isFinite(v)) throw bad('a number'); break;
      case 'string': if (typeof v !== 'string') throw bad('a string'); break;
      case 'bool': if (typeof v !== 'boolean') throw bad('true/false'); break;
      case 'vec3': if (!Array.isArray(v) || v.length !== 3 || v.some((x) => typeof x !== 'number')) throw bad('[x,y,z] numbers'); break;
      case 'radius': if (!(typeof v === 'number' || (Array.isArray(v) && v.length === 2 && v.every((x) => typeof x === 'number')))) throw bad('a number or [r0, r1]'); break;
      case 'point':
        if (!(typeof v === 'string' || (Array.isArray(v) && v.length === 3 && v.every((x) => typeof x === 'number')) || (v && typeof v === 'object' && 'at' in v)))
          throw bad('[x,y,z], "bone.head|tail|mid", "bone@t", or {at, offset}');
        break;
      case 'enum': if (!spec.enum.includes(v)) throw bad(`one of ${spec.enum.join('|')}`); break;
      case 'strings': if (typeof v === 'string') v = [v]; if (!Array.isArray(v) || v.some((x) => typeof x !== 'string')) throw bad('string or list of strings'); break;
      case 'object': if (!v || typeof v !== 'object' || Array.isArray(v)) throw bad('an object'); break;
      case 'array': if (!Array.isArray(v)) throw bad('an array'); break;
      case 'color': case 'any': break;
    }
    p[k] = v;
  }
  return p;
}

// afterOp(i, state) (optional): called after each op (core/watch.js tags each bone, shape and solid with the op that made it)
// effect parts that only a replaced clip ever showed would stay in the model, hidden and paid for (and doubled by the
// next gesture). Only what is invisible without its clip goes; a carrier bone goes with everything under it.
function dropOrphans(state, old) {
  const refs = (c) => ['keys', 'quats', 'moves', 'positions', 'scales'].flatMap((f) => Object.keys(c?.[f] || {}));
  const mine = new Set(refs(old)), used = new Set(state.clips.flatMap(refs));
  const gone = new Set(state.bones.filter((b) => b.fx && mine.has(b.name) && !used.has(b.name)).map((b) => b.name));
  const holds = new Set([...state.solids, ...state.shapes].flatMap((x) => [x.bone, ...(x.bones || [])]));
  for (let again = true; again;) {
    again = false;
    for (const b of state.bones) {
      if (gone.has(b.name) && ((holds.has(b.name) && !b.hideAtRest) || state.bones.some((k) => k.parent === b.name && !gone.has(k.name)))) { gone.delete(b.name); again = true; }
    }
  }
  if (gone.size) {
    state.solids = state.solids.filter((x) => !gone.has(x.bone));
    state.shapes = state.shapes.filter((x) => !gone.has(x.bone));
    state.bones = state.bones.filter((x) => !gone.has(x.name));
  }
  return [...gone];
}
export function replay(ops, afterOp = null) {
  const state = newState();
  const results = [];
  ops.forEach((raw, i) => {
    try {
      const p = validate(raw.op, raw);
      results.push(OPS[raw.op].apply(state, p) ?? null);
      afterOp?.(i, state);
    } catch (e) {
      e.message = `op #${i} (${raw.op}): ${e.message}`;
      e.opIndex = i;
      throw e;
    }
  });
  return { state, results };
}
setReplay(replay); // include replays the docs it pulls in

// One reply of op help: as many whole ops as fit, in the order asked, and the rest named. (A longer reply overflows
// the AI client, which puts it in a file: batch b1214, 61 KB.)
export function fitDocs(docs, order, cap = 40000) {
  const names = [...new Set([...order.filter((n) => docs[n] !== undefined), ...Object.keys(docs)])], out = {}, rest = [];
  let size = 0;
  for (const n of names) {
    const len = JSON.stringify(docs[n]).length;
    if (size && size + len > cap) { rest.push(n); continue; }
    out[n] = docs[n]; size += len;
  }
  return rest.length ? { ...out, not_shown: `${rest.length} more did not fit in one reply: guide {ops:${JSON.stringify(rest)}}` } : out;
}

// Compact docs for the AI (list_ops / MCP tool description).
export function opDocs(which) {
  const out = {};
  // gesture kinds: 'gesture' = every kind in full, 'gesture.drip' = one kind; the default catalogue lists kind names
  for (const w of which || []) { const m = /^gestures?[.:](.+)$/.exec(w); if (m) { const g = gestureDocs(m[1]); out[w] = g || `no gesture kind '${m[1]}'`; } }
  for (const [name, d] of Object.entries(OPS)) {
    if (which && !which.includes(name)) continue;
    out[name] = {
      group: d.group, summary: d.summary,
      params: Object.fromEntries(Object.entries(d.params).map(([k, s]) => [k, `${s.type}${s.required ? ' (required)' : ''}${s.default !== undefined ? ` = ${JSON.stringify(s.default)}` : ''}: ${s.desc}`])),
      ...(d.example ? { example: d.example } : {}),
      ...(name === 'gesture' ? (which?.includes('gesture') ? gestureDocs('lines') : { kinds: gestureDocs('compact') }) : {}),
    };
  }
  return out;
}
