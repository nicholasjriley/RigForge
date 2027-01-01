// Rig Forge viewer: Rig Forge docs (built by the server) and any glTF model (.glb, shown as it is). URL params (all optional):
//   doc=name  glb=<url of a .glb>  views=1|4  mode=shaded|weights|bones|wire|colliders|sockets  bone=<name>  clip=<name>  t=<sec>  play=1
//   labels=1  hud=0  flex=<bone>&axis=0|1|2&deg=70  yaw=<deg>
//   attach=grip.R:sword,back:shield (show other docs parented to sockets)  lod=1 (show that LOD level)
//   rig=skinned|rigid|static  vertices=keep|weld|flat (show that export variant; default = the doc's settings)
//   camera: view=front|right|back|left|3/4|top|under  pitch=<deg, 90 = down>  zoom=<x>  quad=turn|axes (views=4)
//           fbones=a,b (frame these bones' skin, in the current pose)  fbox=x0,y0,z0,x1,y1,z1 (frame a box)
//   sheet=clip@t@view;clip@t@view;...  cols=N   a contact sheet: one tile per cell (clip '' = bind pose, view default
//           3/4), all on one scale, each labelled; one page load instead of one per pose
//   textures=vertex   show the vertex-colour preview of a baked doc (no texture bake: fast)
//   watch=auto|always|off   draw the build while the server makes the model (web/watch.js; default auto = when slow)
//   kid=0..1   show the model as a youngster: smaller, bigger head, bigger feet, shorter tail (1 = the full recipe).
//           Only bone scales on the loaded GLB, nothing rebuilt: what a game can do with the adult model at run time
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { peopleLook, cloneMaterial } from './people.js';
import { websLook } from './webs.js';
import { glowLook } from './glow.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { initEdit } from './edit.js';
import { initWatch, watchMode, setWatchMode } from './watch.js';
import { initUnfold } from './unfold.js';
import { initDocSearch, show as showDoc } from './docsearch.js';
import { toast, initHelp, screenshot, fillMaterials, fillMorphs, initOpen } from './panels.js';
import { pointerTracks } from './mattrack.js';

const Q = new URLSearchParams(location.search);
const opt = {
  doc: Q.get('doc'), glb: Q.get('glb'), views: Number(Q.get('views') || 1), mode: Q.get('mode') || 'shaded', bone: Q.get('bone') || '',
  clip: Q.get('clip') || '', t: Q.has('t') ? Number(Q.get('t')) : null, play: Q.get('play') === '1', labels: Q.get('labels') === '1', dark: Q.get('dark') === 'true' || Q.get('dark') === '1',
  hud: Q.get('hud') !== '0', flex: Q.get('flex'), axis: Number(Q.get('axis') || 0), deg: Number(Q.get('deg') || 70), yaw: Number(Q.get('yaw') || 0),
  view: Q.get('view') || '', pitch: Q.has('pitch') ? Number(Q.get('pitch')) : null, zoom: Number(Q.get('zoom') || 1), quad: Q.get('quad') || 'turn', cut: Q.get('cut') === 'true' || Q.get('cut') === '1',
  fbones: (Q.get('fbones') || '').split(',').filter(Boolean), fbox: Q.has('fbox') ? Q.get('fbox').split(',').map(Number) : null,
  cutat: Q.has('cutat') ? Q.get('cutat').split(',').map(Number) : null,
  // blend-shape weights to show: morph=jawOpen:1,blink.L:0.5 (applied after any clip, so they win)
  attach: (Q.get('attach') || '').split(',').filter(Boolean).map((kv) => { const i = kv.lastIndexOf(':'); return { socket: kv.slice(0, i), doc: kv.slice(i + 1) }; }),
  lod: Number(Q.get('lod') || 0), rig: Q.get('rig') || '', vertices: Q.get('vertices') || '', textures: Q.get('textures') || '', textureSize: Number(Q.get('textureSize') || 0),
  sheet: (Q.get('sheet') || '').split(';').filter((c) => c.length).map((c) => { const [clip, t, view] = c.split('@'); return { clip: clip || '', t: t === '' || t == null ? 0 : Number(t), view: view || '3/4' }; }), cols: Number(Q.get('cols') || 0),
  kid: Math.max(0, Math.min(1, Number(Q.get('kid') || 0))),
  morph: Object.fromEntries((Q.get('morph') || '').split(',').filter(Boolean).map((kv) => { const i = kv.lastIndexOf(':'); return [kv.slice(0, i), Number(kv.slice(i + 1))]; })),
};
function applyMorphs() {
  if (!model || !Object.keys(opt.morph).length) return;
  model.traverse((o) => {
    if (!o.morphTargetDictionary) return;
    for (const [k, w] of Object.entries(opt.morph)) { const i = o.morphTargetDictionary[k]; if (i != null) o.morphTargetInfluences[i] = w; }
  });
}
// ---------- kid: the adult model shown as a youngster (docs/CREATURE_KITS_PLAN.md §3.4, "runtime recipe").
// The whole model at 60%, then bone scales: the head 1.45x (a little less forward, so the snout doesn't jut), eye bones
// 1.15x more than the head, ground-contact leaf bones (toes, paws, hooves) 1.3x flat (wider and longer, not taller, so
// nothing sinks into the floor), the first tail bone 0.85x (the whole tail with it). The lower jaw grows less than the
// head (as long, not as deep) and its hinge stays near where the adult's was, so the back of the jaw tucks into the
// head instead of hanging below the neck as a step; the last neck bone grows a little (1.15x) to meet the bigger head.
// Every factor below is the bone's size against the adult's (children inherit, so each bone gets its factor divided by
// its nearest scaled ancestor's). Rig Forge bones carry no rest rotation, so a bone's scale axes are the doc's (x
// across, y up, z forward). Clips here animate rotation and root position only; a clip that does write a bone's scale
// keeps it, the kid factor goes on top.
const KID = {
  size: 0.6, head: [1.45, 1.45, 1.25], neck: [1.15, 1.15, 1.15], eye: [1.67, 1.67, 1.67], feet: [1.3, 1, 1.3], tail: [0.85, 0.85, 0.85],
  // jaw: its size; jawHinge: how far the hinge sits from the head's pivot against the adult (the head's 1.45 would drop it)
  jaw: [1.25, 1.1, 1.25], jawHinge: [1, 1.05, 1.25],
};
let kidBones = []; // { name, bone, k (full-recipe factor), why, up (nearest scaled ancestor), hinge?, bindPos, last, lastPos }
function findKidBones() {
  kidBones = [];
  if (!skel || !summary) return;
  const byName = new Map(skel.bones.map((b) => [b.name, b])), parents = new Set(summary.bones.map((b) => b.parent).filter(Boolean));
  const sbOf = new Map(summary.bones.map((b) => [b.name, b]));
  const box = new THREE.Box3().setFromObject(model), low = box.min.y + 0.15 * (box.max.y - box.min.y);
  const firstTail = summary.bones.find((b) => /^tail(_?1|\.1)?$/i.test(b.name) && !/^tail/i.test(b.parent || ''));
  const headSb = sbOf.get('head'), neckSb = headSb && /neck/i.test(headSb.parent || '') ? sbOf.get(headSb.parent) : null;
  const chosen = new Map();
  for (const sb of summary.bones) {
    let k = null, why = '', hinge = null;
    if (sb === headSb) { k = KID.head; why = 'head'; }
    else if (sb === neckSb) { k = KID.neck; why = 'neck'; }
    else if (/^eye([._]|$)/i.test(sb.name)) { k = KID.eye; why = 'eye'; }
    else if (headSb && sb.parent === 'head' && /jaw|mandible/i.test(sb.name)) { k = KID.jaw; why = 'jaw'; hinge = KID.jawHinge; }
    else if (sb === firstTail) { k = KID.tail; why = 'tail'; }
    else if (!parents.has(sb.name) && sb.head[1] < low && !/tail|jaw|muzzle|head|ear|horn|crest|wing|finger|tongue|beak|bill/i.test(sb.name)) { k = KID.feet; why = 'feet'; }
    const b = k && byName.get(SAN(sb.name));
    if (b) chosen.set(sb.name, { name: sb.name, bone: b, k, why, hinge, bindPos: b.position.clone(), up: null, last: null, lastPos: null });
  }
  for (const e of chosen.values()) { // nearest scaled ancestor: its factor is already in this bone's world scale
    for (let p = sbOf.get(e.name)?.parent; p; p = sbOf.get(p)?.parent) if (chosen.has(p)) { e.up = chosen.get(p); break; }
    kidBones.push(e);
  }
}
function applyKid() {
  if (!model) return;
  const a = opt.kid, lerp = (v) => 1 + (v - 1) * a, total = (e) => (e ? e.k.map(lerp) : [1, 1, 1]);
  model.scale.setScalar(lerp(KID.size));
  for (const e of kidBones) {
    const T = total(e), U = total(e.up), f = T.map((v, i) => v / U[i]), s = e.bone.scale;
    // untouched since our last write (no clip scale track, no skel.pose()): take the old factor out first
    if (e.last && s.equals(e.last.v)) s.set(s.x / e.last.f[0], s.y / e.last.f[1], s.z / e.last.f[2]);
    s.set(s.x * f[0], s.y * f[1], s.z * f[2]);
    e.last = { v: s.clone(), f };
    if (!e.hinge) continue;
    // the hinge: its offset from the parent's pivot is scaled by the parent's factor; this puts it at hinge x the adult's
    const p = e.bone.position, base = e.lastPos && !p.equals(e.lastPos) ? p.clone() : e.bindPos, H = e.hinge.map(lerp);
    p.set(base.x * H[0] / U[0], base.y * H[1] / U[1], base.z * H[2] / U[2]);
    e.lastPos = p.clone();
  }
}
function kidUI() {
  const btn = document.getElementById('kid'), amt = document.getElementById('kidamt'), note = document.getElementById('kidnote');
  btn.classList.toggle('on', opt.kid > 0); amt.value = String(opt.kid);
  const groups = {}; for (const e of kidBones) (groups[e.why] ||= []).push(e.name);
  note.textContent = !opt.kid ? '' : `${Math.round((1 + (KID.size - 1) * opt.kid) * 100)}% size` +
    (kidBones.length ? ' · ' + Object.entries(groups).map(([w, n]) => `${w}: ${n.join(', ')}`).join(' · ') : ' · no head / feet / tail bones found: size only');
}
function setKid(a) {
  opt.kid = Math.max(0, Math.min(1, a));
  if (opt.kid) lastKid = opt.kid;
  applyKid(); kidUI();
  syncUrl();
}
let lastKid = opt.kid || 1;
// yaw 90 stands the camera at +X, the character's LEFT: 'right' is its right side, at -X
const PRESET = { front: [0, 3], right: [-90, 3], back: [180, 3], left: [90, 3], '3/4': [-35, 12], top: [0, 90], under: [0, -90] };
// hud=0 (headless renders): the 3D view alone, the whole window
document.body.classList.toggle('bare', !opt.hud);
opt.yawSet = Q.has('yaw'); opt.view0 = opt.view; // (a camera preset clicked later replaces the URL's yaw)

const canvas = document.getElementById('c'), lc = document.getElementById('labels'), lx = lc.getContext('2d');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(2, devicePixelRatio));
renderer.outputColorSpace = THREE.SRGBColorSpace;
// Studio look for shaded views: soft shadows from the key light (a collar shades the chest, a hat brim the face) on a
// shadow-catching floor, and neutral tone mapping so bright cloth keeps its colour instead of clipping.
renderer.shadowMap.enabled = !opt.cut; // (a lid cut away must not go on shading what is inside)
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const scene = new THREE.Scene();
scene.background = new THREE.Color('#2a2e36');
// Reflections for metals (a metal with nothing to reflect renders black): a neutral studio room, kept dim so
// non-metal surfaces look as before.
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
// Polished metal needs things with edges to reflect, or a mirror is a flat grey card and brass looks like mustard: a
// horizon between a dark floor and a paler wall, and a few bright windows. Only metal parts see this room.
function studio() {
  const room = new THREE.Scene();
  room.add(new THREE.Mesh(new THREE.SphereGeometry(20, 48, 24), new THREE.ShaderMaterial({ side: THREE.BackSide,
    vertexShader: 'varying vec3 d; void main() { d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'varying vec3 d; void main() { float y = normalize(d).y; vec3 low = vec3(0.86, 0.85, 0.83), top = vec3(0.3, 0.36, 0.47), under = vec3(0.09, 0.075, 0.062); gl_FragColor = vec4(y < 0.0 ? mix(low * 0.35, under, smoothstep(0.0, 0.3, -y)) : mix(low, top, smoothstep(0.0, 0.7, y)), 1.0); }' })));
  // [turn from the front, lift, width, height, brightness]
  for (const [az, el, w, h, k] of [[9, 4, 1.1, 8, 1.7], [-8, 4, 0.35, 8, 1.4], [30, 12, 3, 9, 3.2], [-55, 8, 1.6, 9, 2.4], [-95, 25, 6, 5, 1.8], [150, 30, 8, 4, 2.2], [0, 82, 9, 9, 1.6]]) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(k, k, k), side: THREE.DoubleSide }));
    const a = (az * Math.PI) / 180, e = (el * Math.PI) / 180;
    m.position.set(Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e)).multiplyScalar(16);
    m.lookAt(0, 0, 0); room.add(m);
  }
  return pmrem.fromScene(room, 0.015).texture;
}
const metalRoom = studio();
scene.environmentIntensity = 0.45;
const hemi = new THREE.HemisphereLight('#f4f1ea', '#3a3530', 1.4); scene.add(hemi);
const sun = new THREE.DirectionalLight('#fff4e6', 2.6); sun.position.set(2, 4, 3); scene.add(sun); scene.add(sun.target);
sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.012;
const fill = new THREE.DirectionalLight('#dfe8ff', 0.7); fill.position.set(-3, 1.5, 2.5); scene.add(fill);
const floor = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.ShadowMaterial({ opacity: 0.38 }));
floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);
const SUN_DIR = new THREE.Vector3(2, 4, 3).normalize();
function fitLights(box) { // aim the key light and its shadow frustum at the model
  const c = box.getCenter(new THREE.Vector3()), r = Math.max(0.2, box.getSize(new THREE.Vector3()).length() * 0.6);
  sun.target.position.copy(c); sun.position.copy(c).addScaledVector(SUN_DIR, r * 3);
  const cam = sun.shadow.camera; cam.left = -r; cam.right = r; cam.top = r; cam.bottom = -r; cam.near = r * 0.5; cam.far = r * 6; cam.updateProjectionMatrix();
  floor.position.y = Math.min(0, box.min.y);
}
const rim = new THREE.DirectionalLight('#9fb7ff', 0.9); rim.position.set(-3, 2, -3); scene.add(rim);
const grid = new THREE.GridHelper(4, 40, '#555b66', '#3a3f48'); scene.add(grid);
// Views from below (pitch < -30): the floor grid would draw over the model and the hemisphere light leaves the
// underside dark, so those views hide the grid and switch on a fill light from underneath.
const under = new THREE.DirectionalLight('#ffffff', 1.6); under.position.set(0.5, -4, 1); under.visible = false; scene.add(under);
const fromBelow = (on) => { grid.visible = !on && look.grid; under.visible = on; floor.visible = !on && look.shadow; };
// the Scene panel's settings (web/view.js applyLook); headless renders keep these defaults
const look = { bg: '#2a2e36', light: 'studio', exposure: 1, grid: true, shadow: true, textures: true };

const cam = new THREE.PerspectiveCamera(30, 1, 0.01, 100);
const controls = new OrbitControls(cam, canvas);
let docOps = [], editor = null, unfold = null;
let people = null, glow = null, model = null, mixer = null, actions = {}, summary = null, skel = null, boneLines = null, origColors = new Map(), colliderWires = [], socketGizmos = [];
let restHidden = []; // effect bones that rest at scale 0 (skeleton.pose() would put them back to 1)
const restPose = () => { skel.pose(); for (const b of restHidden) b.scale.setScalar(0); };
let frame = { center: new THREE.Vector3(0, 0.9, 0), size: 2 };
let frameBox = null; // what the cameras fit: the whole model, or the focus region
let sheetFocus = []; // contact sheet with a focus: one box per tile
// vw: draw this wide whatever the window is (renders under 500 px: Chrome will not open a window that narrow)
const stage = document.getElementById('stage');
const viewWidth = () => Number(Q.get('vw')) || stage.clientWidth || innerWidth;
const viewHeight = () => stage.clientHeight || innerHeight;
// the build drawn while the server makes the model (web/watch.js): frames its own box on a fresh load, hides the old
// model while it draws
const watch = initWatch({
  scene, boneColor,
  frame: (b) => { frameBox = b; frame.center = b.getCenter(new THREE.Vector3()); frame.size = b.getSize(new THREE.Vector3()).length(); fitLights(b); setCamera(); },
  showModel: (v) => { if (model) model.visible = v; },
});
const clock = new THREE.Clock();
// GLTFLoader sanitises node names ("upperArm.L" -> "upperArmL"); compare in that form.
const SAN = (n) => THREE.PropertyBinding.sanitizeNodeName(n);

function prepMesh(o) {
  // see-through parts (steam, mist, glass below 60%) cast no solid shadow
  const thin = !Array.isArray(o.material) && o.material.transparent && o.material.opacity < 0.6;
  o.castShadow = !thin; o.receiveShadow = true;
  o.material = cloneMaterial(o.material); o.material.vertexColors = true; o.material.side = opt.cut || o.material.userData.web ? THREE.DoubleSide : THREE.FrontSide; // (cut solids show their insides)
  // remember the GLB's own surface (baked textures, metal/rough/emissive) so the weight views can swap it out
  const m = o.material;
  if (!m.metalnessMap && m.metalness >= 0.6) { m.envMap = metalRoom; m.envMapIntensity = 1.15; }
  // (a baked GLB is one material, metal where its map says: the metal texels alone take the room's reflections brighter)
  else if (m.metalnessMap) {
    m.envMap = metalRoom; m.envMapIntensity = 0.45;
    m.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace('#include <lights_fragment_maps>', '#include <lights_fragment_maps>\n#ifdef USE_ENVMAP\nradiance *= mix(1.0, 2.6, metalnessFactor);\n#endif'); };
  }
  m.userData.surface = { envMap: m.envMap,  map: m.map, metalnessMap: m.metalnessMap, roughnessMap: m.roughnessMap, aoMap: m.aoMap, emissiveMap: m.emissiveMap, metalness: m.metalness, roughness: m.roughness, emissive: m.emissive.clone(), opacity: m.opacity, glass: m.transparent };
  // de-interleave colour so weight views can rewrite it (a baked GLB has no vertex colour: start from white)
  const c = o.geometry.getAttribute('color'), n = o.geometry.getAttribute('position').count;
  o.userData.hadColor = !!c; // (the Materials list says which use vertex colours)
  const plain = new THREE.BufferAttribute(new Float32Array(n * 3).fill(1), 3);
  if (c) for (let i = 0; i < c.count; i++) plain.setXYZ(i, c.getX(i), c.getY(i), c.getZ(i));
  o.geometry.setAttribute('color', plain);
  origColors.set(o, plain.clone());
}
// The version shown: an LOD level (0 = full) and export overrides (rig, vertices), as a query string. Fetched GLBs and
// their export reports are kept per version, so flipping back and forth is instant.
const variantQuery = () => [opt.lod && `lod=${opt.lod}`, opt.rig && `rig=${opt.rig}`, opt.vertices && `vertices=${opt.vertices}`, opt.textures && `textures=${opt.textures}`, opt.textureSize && `textureSize=${opt.textureSize}`].filter(Boolean).join('&');
const fetched = new Map(); // `${doc}|${hash}|${query}` -> {buf, vi}
let versionInfo = null, loadSeq = 0;
let source = null;   // what is shown: { kind: 'doc' | 'preview' (a doc opened from a file, not saved) | 'glb', name, file?, url? }
let loaded = null;   // { gltf, bytes, sockets, colliders } of the model on show
const previewDocs = new Set(); // docs opened from a file this session (server: not in the models folder yet)
async function fetchVersion(name, hash, { fresh = false, rebuild = false } = {}) {
  const q = variantQuery(), key = `${name}|${hash}|${q}`;
  if (fetched.has(key) && !rebuild) return fetched.get(key);
  // not built yet: watch the server build it (returns at once when it is cached, or when watching is off)
  await watch.start(name, hash, [q, rebuild && 'rebuild=1'].filter(Boolean).join('&'), { fresh, force: rebuild });
  // one after the other: the report reuses the export the GLB request just cached on the server
  const gr = await fetch(`/api/doc/${name}/glb?h=${hash}${q ? '&' + q : ''}`);
  if (!gr.ok) throw new Error((await gr.json()).error);
  const buf = await gr.arrayBuffer();
  const ir = await fetch(`/api/doc/${name}/glbinfo?h=${hash}${q ? '&' + q : ''}`);
  const vi = ir.ok ? await ir.json() : null;
  for (const k of fetched.keys()) if (!k.startsWith(`${name}|${hash}|`)) fetched.delete(k);
  if (fetched.size >= 12) fetched.delete(fetched.keys().next().value);
  fetched.set(key, { buf, vi });
  return { buf, vi };
}
// keep: flipping versions of the same doc keeps the camera, the clip and its time
async function loadDoc(name, { keep = false, rebuild = false } = {}) {
  const seq = ++loadSeq;
  const sum = await (await fetch(`/api/doc/${name}/summary`)).json();
  if (sum.error) throw new Error(sum.error);
  let buf, vi, gltf;
  try {
    ({ buf, vi } = await fetchVersion(name, sum.hash, { fresh: !keep || !model, rebuild }));
    gltf = await new GLTFLoader().parseAsync(buf, '');
  } catch (e) { if (seq === loadSeq) watch.abort(); throw e; }
  if (seq !== loadSeq) return; // a later click won
  const was = source;
  summary = sum; versionInfo = vi; source = { kind: sum.preview ? 'preview' : 'doc', name };
  if (sum.preview) previewDocs.add(name); else previewDocs.delete(name);
  if (was?.kind === 'glb') keep = false;
  unfold?.refresh(); // (the Unfold panel, when open: this doc's template, and whether the model changed since)
  await present(gltf, buf.byteLength, keep);
  const doc = await (await fetch(`/api/doc/${name}`)).json();
  docOps = doc.ops;
  document.getElementById('ops').value = doc.ops.map((o) => JSON.stringify(o)).join('\n');
  editor?.loaded();
  // (view: the camera and clip time now, for checks that flipping versions keeps them)
  window.__rf = { ready: true, hash: summary.hash, source: source.kind, version: { lod: opt.lod, rig: opt.rig || null, vertices: opt.vertices || null },
    kid: () => ({ amount: opt.kid, size: +model.scale.x.toFixed(4), bones: kidBones.map((e) => ({ name: e.name, why: e.why, scale: e.bone.scale.toArray().map((v) => +v.toFixed(4)), ...(e.hinge ? { pos: e.bone.position.toArray().map((v) => +v.toFixed(4)), bindPos: e.bindPos.toArray().map((v) => +v.toFixed(4)) } : {}) })) }),
    view: () => ({ cam: cam.position.toArray().map((v) => +v.toFixed(4)), target: controls.target.toArray().map((v) => +v.toFixed(4)), clip: opt.clip || null, time: +(mixer?.time ?? 0).toFixed(3) }) };
  document.title = 'ready · ' + name;
}

// A glTF model as it is, with no doc behind it: an exported file from the list, a dropped / picked file, or ?glb=<url>.
// data: the .glb bytes (or a .gltf's JSON text with its data inside); meta: { name, file?, url?, bytes }
async function loadGlb(data, meta) {
  const seq = ++loadSeq;
  const gltf = await new GLTFLoader().parseAsync(data, '');
  if (seq !== loadSeq) return;
  if (editor && document.getElementById('editbtn').classList.contains('on')) document.getElementById('editbtn').click(); // (edits write a doc: off)
  watch.abort();
  opt.doc = null; opt.lod = 0; opt.rig = ''; opt.vertices = ''; opt.textures = '';
  source = { kind: 'glb', ...meta };
  summary = glbSummary(gltf); versionInfo = null; docOps = [];
  document.getElementById('ops').value = '';
  await present(gltf, meta.bytes ?? (data.byteLength || data.length), false);
  window.__rf = { ready: true, hash: null, source: 'glb', version: { lod: opt.lod }, view: () => ({ cam: cam.position.toArray().map((v) => +v.toFixed(4)), target: controls.target.toArray().map((v) => +v.toFixed(4)), clip: opt.clip || null, time: +(mixer?.time ?? 0).toFixed(3) }) };
  document.title = 'ready · ' + meta.name;
}
// What the doc summary gives a doc's GLB, read from the file itself: the bones (head = rest position in the world; tail
// in the bone's own frame, toward its children, so bone lines and labels work on any rig)
function glbSummary(gltf) {
  gltf.scene.updateMatrixWorld(true);
  const bones = [], size = new THREE.Box3().setFromObject(gltf.scene).getSize(new THREE.Vector3()).length() || 1;
  gltf.scene.traverse((o) => {
    if (!o.isBone) return;
    const kids = o.children.filter((c) => c.isBone), head = o.getWorldPosition(new THREE.Vector3());
    let tl = kids.length ? kids.reduce((a, c) => a.add(c.position), new THREE.Vector3()).multiplyScalar(1 / kids.length) : o.position.clone().multiplyScalar(o.parent?.isBone ? 0.5 : 0);
    if (tl.lengthSq() < 1e-12) { const s = o.getWorldScale(new THREE.Vector3()).x || 1; tl = new THREE.Vector3(0, (size * 0.03) / s, 0); }
    bones.push({ name: o.name, parent: o.parent?.isBone ? o.parent.name : null, head: head.toArray(), tail: head.toArray(), tailLocal: tl.toArray() });
  });
  return { bones, shapes: [], solids: [], ops: 0, settings: {}, hash: null };
}
// A GLB's own levels of detail: add_lods 'nodes' holders (extras.lod = level, hidden) or MSFT_lod (levels kept outside
// the scene: loaded here next to the node they replace). -> { levels: Map(level -> [objects]), base: [objects] }
async function localLods(gltf) {
  const J = gltf.parser.json, levels = new Map(), base = [];
  gltf.scene.traverse((o) => { if (o.userData?.lod >= 1) { if (!levels.has(o.userData.lod)) levels.set(o.userData.lod, []); levels.get(o.userData.lod).push(o); } });
  if (levels.size) { gltf.scene.traverse((o) => { if (o.isMesh && !onLodHolder(o)) base.push(o); }); return { levels, base }; }
  for (const [i, n] of (J.nodes || []).entries()) {
    const ids = n.extensions?.MSFT_lod?.ids;
    if (!ids?.length) continue;
    try {
      const node = await gltf.parser.getDependency('node', i);
      if (!node.parent) continue;
      base.push(node);
      for (const [k, id] of ids.entries()) {
        const lv = await gltf.parser.getDependency('node', id);
        if (!lv || lv === node) continue;
        lv.userData.lod = k + 1; lv.visible = false;
        lv.traverse((o) => { if (o.isMesh) { prepMesh(o); if (o.isSkinnedMesh) o.frustumCulled = false; } });
        node.parent.add(lv);
        if (!levels.has(k + 1)) levels.set(k + 1, []);
        levels.get(k + 1).push(lv);
      }
    } catch (e) { console.warn('MSFT_lod level not loaded:', e.message); }
  }
  return { levels, base };
}
const onLodHolder = (o) => { for (let p = o; p; p = p.parent) if (p.userData?.lod >= 1) return true; return false; };
let glbLods = null; // the shown GLB file's own levels
function showLocalLod(n) {
  if (!glbLods) return;
  opt.lod = n;
  for (const o of glbLods.base) o.visible = n === 0;
  for (const [k, objs] of glbLods.levels) for (const o of objs) o.visible = k === n;
  showInfo(); fillVersions(); syncUrl();
}

// Put a loaded glTF on show (a doc's GLB or a file): prepare its meshes, sockets, colliders, clips, frame it, fill the
// panels. keep: same doc again (a version flip, an edit): keep the camera, the clip and its time.
async function present(gltf, bytes, keep) {
  // (keep the camera of a watched build's own framing only when the model was shown before it)
  const kept = keep && model ?{ pos: cam.position.clone(), up: cam.up.clone(), target: controls.target.clone(), time: mixer?.time ?? 0, frameBox } : null;
  if (model) scene.remove(model);
  model = gltf.scene; scene.add(model);
  watch.finish();
  origColors.clear();
  skel = null;
  people = await peopleLook(gltf); // (add_person style 'real': its skin, hair and cloth; other models are left alone)
  model.traverse((o) => {
    if (o.isSkinnedMesh) { skel = o.skeleton; o.frustumCulled = false; restHidden = skel.bones.filter((b) => b.scale.lengthSq() < 1e-12); }
    if (o.isMesh && !o.userData.look) prepMesh(o);
    // add_lods embed 'nodes': the levels sit in the scene next to LOD0; show LOD0 only (the switcher shows the rest)
    if (o.userData?.lod >= 1) o.visible = false;
  });
  websLook(gltf); // (add_membrane: light through a wing or fin)
  if (opt.dark) { Object.assign(look, { bg: '#05060a', light: 'dark', grid: false }); applyLook(); }
  glow = glowLook(gltf); // (add_insides, glow_clip: light that runs through a body; nothing for other models)
  // sockets: small axes (x red, y green, z blue = the attached prop's axes) shown with the bones; attach= parents
  // other docs' GLBs to them (a sword in grip.R) so a render shows how a prop sits and follows the clip
  socketGizmos = [];
  const socketNodes = []; model.traverse((o) => { if (o.userData?.socket) socketNodes.push(o); });
  for (const sn of socketNodes) {
    const g = new THREE.BufferGeometry(), L = 1;
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, 0, L, 0, 0, 0, 0, 0, 0, L, 0, 0, 0, 0, 0, 0, L]), 3));
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array([1, .3, .3, 1, .3, .3, .3, 1, .3, .3, 1, .3, .4, .6, 1, .4, .6, 1]), 3));
    const ax = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ vertexColors: true, depthTest: false, transparent: true }));
    ax.renderOrder = 12; ax.visible = opt.mode === 'bones' || opt.mode === 'sockets'; ax.userData.gizmo = true; ax.scale.setScalar(1e-4); // sized after framing (a 1 m gizmo would blow up the fit)
    sn.add(ax); socketGizmos.push(ax);
  }
  for (const a of opt.attach) {
    const sn = socketNodes.find((o) => o.userData.socket.name === a.socket);
    if (!sn) { console.warn(`attach: no socket '${a.socket}'`); continue; }
    const r = await fetch(`/api/doc/${a.doc}/glb`);
    if (!r.ok) { console.warn(`attach: no doc '${a.doc}'`); continue; }
    const g2 = await new GLTFLoader().parseAsync(await r.arrayBuffer(), '');
    g2.scene.traverse((o) => { if (o.isSkinnedMesh) o.frustumCulled = false; if (o.isMesh) prepMesh(o); });
    g2.scene.userData.attached = a.doc;
    sn.add(g2.scene);
  }
  await pointerTracks(gltf, model); // (material tracks, KHR_animation_pointer: GLTFLoader skips them; web/mattrack.js)
  mixer = new THREE.AnimationMixer(model);
  mixer.addEventListener('finished', () => { opt.play = false; syncTransport(); syncUrl(); }); // (a clip played once reached its end)
  actions = Object.fromEntries(gltf.animations.map((a) => [a.name, mixer.clipAction(a)]));
  findKidBones(); applyKid(); kidUI(); // (before framing: kid=1 renders frame the kid)
  // frame
  const box = new THREE.Box3().setFromObject(model);
  frame.center = box.getCenter(new THREE.Vector3()); frame.dims = box.getSize(new THREE.Vector3()); frame.size = frame.dims.length();
  fillUI();
  applyMode(); applyClip(); applyFlex(); applyMorphs(); applyKid();
  // Frame the pose actually shown: a raised arm or root motion (a walk that travels) leaves the rest-pose box.
  frame.box = box;
  let shown = box;
  // a clip with no time (playing, or picked to watch): frame its whole motion, not just its first pose (the tank's
  // raised AA barrels left the top of the view); a clip at a time t (renders): that pose
  if (opt.clip && opt.t == null) shown = clipBox().union(box);
  // a contact sheet: every tile on one scale, so frame everything any cell shows
  sheetFocus = [];
  if (opt.sheet.length) { shown = box.clone(); for (const cell of opt.sheet) { poseCell(cell); model.updateMatrixWorld(true); shown.union(new THREE.Box3().setFromObject(model, true)); sheetFocus.push(focusBox()); } sheetFocus = oneScale(sheetFocus); }
  else if (opt.clip || opt.flex) { model.updateMatrixWorld(true); shown = new THREE.Box3().setFromObject(model, true).union(box); }
  frameBox = kept?.frameBox || focusBox() || shown;
  fitLights(shown);
  if (kept && opt.clip && actions[opt.clip]) mixer.setTime(Math.min(kept.time, Math.max(0, actions[opt.clip].getClip().duration - 1e-4)));
  for (const ax of socketGizmos) ax.scale.setScalar(Math.max(0.03, frame.size * 0.05));
  // add_colliders: nodes carrying extras.collider (children of their bones, so they follow every clip) get a wire
  // shape for the 'colliders' view. Added AFTER framing so they don't move the camera.
  colliderWires = [];
  const holders = []; model.traverse((o) => { if (o.userData?.collider) holders.push(o); });
  holders.forEach((o, i) => {
    const c = o.userData.collider;
    const geo = c.type === 'capsule' ? new THREE.CapsuleGeometry(c.radius, c.height, 4, 12) : c.type === 'sphere' ? new THREE.SphereGeometry(c.radius, 12, 8) : new THREE.BoxGeometry(...c.size);
    const col = c.controller ? '#9aa4b2' : c.props ? '#ff9a3c' : new THREE.Color().setHSL((i * 0.618) % 1, 0.85, 0.6);
    const w = new THREE.LineSegments(new THREE.EdgesGeometry(geo, 1), new THREE.LineBasicMaterial({ color: col, depthTest: false, transparent: true, opacity: c.controller ? 0.5 : 0.95 }));
    w.renderOrder = 11; w.visible = opt.mode === 'colliders'; w.userData.wire = true; o.add(w); colliderWires.push(w);
  });
  glbLods = source.kind === 'glb' ? await localLods(gltf) : null;
  if (glbLods && !glbLods.levels.size) glbLods = null;
  if (glbLods) showLocalLod(0);
  loaded = { gltf, bytes, sockets: socketNodes.length, colliders: holders.length };
  showInfo();
  fillVersions();
  if (kept) { cam.position.copy(kept.pos); cam.up.copy(kept.up); controls.target.copy(kept.target); controls.update(); } else setCamera();
  if (opt.hud) panelsFor(gltf);
  render();
}

// What the model is: the GLB as the viewer has it (triangles, vertices, draws, size...) and the doc behind it.
// Vertices count each vertex buffer once (Rig Forge's per-material primitives share one).
const fmtN = (n) => (n >= 1e4 ? `${(n / 1000).toFixed(1)}k` : String(n));
function showInfo() {
  if (!loaded) return;
  const { gltf, bytes, sockets, colliders } = loaded, name = source.name, isDoc = source.kind !== 'glb';
  let tris = 0, draws = 0, skinned = 0, morphs = 0;
  const verts = new Set(), mats = new Set(), texs = new Set();
  gltf.scene.traverseVisible((o) => { // (embed 'nodes' levels are hidden: count what is drawn)
    if (!o.isMesh || o.userData.gizmo || o.userData.wire || o.userData.look) return;
    draws++; if (o.isSkinnedMesh) skinned++;
    const g = o.geometry, p = g.attributes.position;
    tris += (g.index ? g.index.count : p.count) / 3;
    verts.add(p);
    if (o.morphTargetDictionary) morphs = Math.max(morphs, Object.keys(o.morphTargetDictionary).length);
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
      mats.add(m.name || m.uuid);
      for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'aoMap']) if (m[k]) texs.add(m[k].uuid);
    }
  });
  const nv = [...verts].reduce((a, p) => a + p.count, 0);
  const d = frame.dims, clips = gltf.animations;
  const longest = clips.reduce((a, c) => Math.max(a, c.duration), 0);
  const vi = versionInfo, levels = vi?.lods?.levels || [], full = levels[0]?.tris;
  const lv = levels.find((L) => L.level === opt.lod), cov = vi?.lods?.coverage;
  const embedded = opt.lod ? 0 : embeddedLodBytes(gltf.parser.json);
  const rows = [
    ...(isDoc ? [['Version', versionLabel(vi) + (opt.lod && vi?.lodPreview ? ' (preview: no add_lods)' : '')]] : [['File', source.file || source.name], ...(opt.lod ? [['Version', `LOD${opt.lod}`]] : [])]),
    ['Triangles', fmtN(Math.round(tris)) + (opt.lod && full ? ` · ${pct(tris / full)} of full` : '')], ['Vertices', fmtN(nv)],
    ...(opt.lod && lv?.deviation ? [['Off by', `max ${fmtLen(lv.deviation.max)} · p95 ${fmtLen(lv.deviation.p95)}${lv.deviation.worstBone || lv.deviation.worstPart ? ` · worst ${lv.deviation.worstBone || lv.deviation.worstPart}` : ''}${lv.deviation.flipped >= 0.0005 ? ` · ${pct(lv.deviation.flipped)} of faces flipped` : ''}`]] : []),
    ...(cov && opt.lod < cov.length ? [['Shown', coverageText(cov, opt.lod)]] : []),
    ...(opt.lod && lv?.notes ? [['Note', lv.notes.join('; ')]] : []),
    ['Size', `${d.x.toFixed(2)} × ${d.y.toFixed(2)} × ${d.z.toFixed(2)} m`],
    [isDoc ? 'GLB' : 'File size', fmtBytes(bytes) + (embedded ? ` · ${fmtBytes(embedded)} of it LOD1–${levels.length ? levels.length - 1 : glbLods?.levels.size} (${vi?.lods?.embed === 'nodes' ? 'nodes, hidden here' : 'MSFT_lod, not drawn here'})` : '')],
    ['Draws', `${draws} mesh${draws === 1 ? '' : 'es'}${skinned ? `, ${skinned} skinned` : ''}`], ['Materials', `${mats.size}${texs.size ? ` · ${texs.size} textures` : ''}`],
    ['Bones', `${summary.bones.length}${skel ? ` (${skel.bones.length} in skin)` : ''}`], ['Clips', clips.length ? `${clips.length} · longest ${longest.toFixed(1)} s` : 'none'],
    ...(isDoc ? [['Doc', `${summary.ops} ops · ${summary.shapes.length} shapes · ${summary.solids.length} solids${source.kind === 'preview' ? ' · not saved' : ''}`]] : gltf.parser.json.asset?.generator ? [['Made by', gltf.parser.json.asset.generator]] : []),
    ...(!isDoc && glbLods ? [['LODs', `${glbLods.levels.size} level${glbLods.levels.size === 1 ? '' : 's'} besides the full model`]] : []),
    ...(morphs ? [['Morphs', String(morphs)]] : []), ...(sockets ? [['Sockets', String(sockets)]] : []), ...(colliders ? [['Colliders', String(colliders)]] : []),
  ];
  const el = document.getElementById('stats');
  el.innerHTML = '';
  for (const [k, val] of rows) { const a = document.createElement('span'), b = document.createElement('b'); a.textContent = k; a.title = ROW_HELP[k] || ''; b.textContent = val; el.append(a, b); }
  el.title = `${name}: what the viewer loaded (the GLB the doc exports${opt.lod ? `, LOD ${opt.lod}` : ''}${opt.rig ? `, rig ${opt.rig}` : ''}${opt.vertices ? `, vertices ${opt.vertices}` : ''})`;
  window.__rfInfo = Object.fromEntries(rows);
}
// what each info row means, for newcomers (the row name's tooltip)
const ROW_HELP = {
  Version: 'Which copy of the model is shown: the full one, a simpler level of detail (LOD), or an export variant',
  File: 'The file shown', 'Made by': 'The program that wrote this file (glTF asset.generator)', LODs: 'Simpler copies of the model inside this file, for far away: Detail level switches them',
  Triangles: 'Triangles drawn: the main cost of a model in a game', Vertices: 'Corner points the GPU processes (corners split where colour, normal or UV changes)',
  'Off by': 'How far this simpler level strays from the full model', Shown: 'When a game shows this level: how much of the screen height the model fills', Note: 'Notes from making this level',
  Size: 'Width × height × depth in metres (x across, y up, z front to back)', GLB: 'Size of the exported .glb file', 'File size': 'Size of the file',
  Draws: 'Separate meshes the GPU draws one by one: fewer is faster', Materials: 'Surface types (colour, roughness, metal, glow) and the image textures they use',
  Bones: 'Bones in the skeleton (in skin: the ones that move the mesh)', Clips: 'Animations in the file: play them in the bar under the model',
  Doc: 'The Rig Forge doc behind it: ops (steps) it is made from', Morphs: 'Blend shapes: sculpted changes like blinks and mouth shapes (sliders under Blend shapes)',
  Sockets: 'Named attach points for props (Display: Sockets shows them)', Colliders: 'Physics shapes for a game engine (Display: Colliders shows them)',
};
const pct = (x) => `${x >= 0.1 ? Math.round(x * 100) : (x * 100).toFixed(1)}%`;
const fmtBytes = (b) => { const kb = b / 1024; return kb > 1024 ? `${(kb / 1024).toFixed(1)} MB` : `${Math.round(kb)} KB`; };
const fmtLen = (m) => (m >= 1 ? `${m.toFixed(2)} m` : `${(m * 1000).toFixed(1)} mm`);
// 'Full', 'LOD2 · 0.25', 'Proxy (LOD3)', plus any export override: 'Full · rigid · flat'
function versionLabel(vi) {
  const L = vi?.lods?.levels.find((x) => x.level === opt.lod);
  const base = !opt.lod ? 'Full' : vi?.proxyLevel === opt.lod ? `Proxy (LOD${opt.lod})${typeof vi?.proxy === 'string' ? ` · ${vi.proxy}` : ''}` : `LOD${opt.lod}${L?.ratio != null ? ` · ratio ${L.ratio}` : ''}`;
  return [base, vi?.rig, vi?.vertices].filter(Boolean).join(' · ');
}
// add_lods coverage (MSFT_screencoverage, one value per level, LOD0 first): level i is drawn while the model fills at
// least coverage[i] of the screen height (and less than coverage[i-1]); the last level's value is also the cull line
function coverageText(cov, i) {
  const lo = pct(cov[i]), hi = i ? pct(cov[i - 1]) : null;
  return `${hi ? `${lo}–${hi}` : `above ${lo}`} of screen height${i === cov.length - 1 ? ', culled below' : ''}`;
}
// bytes the add_lods levels take up inside a full GLB: the meshes under the level holders (extras.lod >= 1) and the
// textures only their materials use
function embeddedLodBytes(J) {
  if (!J?.nodes || !J.bufferViews) return 0;
  const lodMeshes = new Set(), walk = (i) => { const n = J.nodes[i]; if (n.mesh != null) lodMeshes.add(n.mesh); for (const c of n.children || []) walk(c); };
  J.nodes.forEach((n, i) => { if (n.extras?.lod >= 1) walk(i); });
  if (!lodMeshes.size) return 0;
  const views = (meshes) => {
    const acc = new Set(), mats = new Set();
    for (const m of meshes) for (const p of J.meshes[m].primitives) {
      for (const a of Object.values(p.attributes)) acc.add(a);
      if (p.indices != null) acc.add(p.indices);
      for (const t of p.targets || []) for (const a of Object.values(t)) acc.add(a);
      if (p.material != null) mats.add(p.material);
    }
    const bv = new Set([...acc].map((a) => J.accessors[a].bufferView).filter((v) => v != null));
    for (const m of mats) for (const t of Object.values(J.materials[m]).flatMap((x) => (x && typeof x === 'object' ? [x.index, ...Object.values(x).map((y) => y?.index)] : [])))
      if (t != null && J.textures?.[t]) { const img = J.images?.[J.textures[t].source]; if (img?.bufferView != null) bv.add(img.bufferView); }
    return bv;
  };
  const mine = views(lodMeshes), others = views(J.meshes.map((_, i) => i).filter((i) => !lodMeshes.has(i)));
  let b = 0; for (const v of mine) if (!others.has(v)) b += J.bufferViews[v].byteLength;
  return b;
}

// Kelly's maximum-contrast set (white/black dropped). Bones are in parent-before-child order, so neighbouring bones
// get neighbouring entries, which this sequence keeps far apart. Past 20 bones it cycles with a lightness shift.
const KELLY = ['#f3c300', '#875692', '#f38400', '#a1caf1', '#be0032', '#c2b280', '#848482', '#008856', '#e68fac', '#0067a5',
  '#f99379', '#604e97', '#f6a600', '#b3446c', '#dcd300', '#882d17', '#8db600', '#654522', '#e25822', '#2b3d26'];
function boneColor(i) {
  const c = new THREE.Color().setStyle(KELLY[i % KELLY.length], THREE.LinearSRGBColorSpace); // raw sRGB values: the caller converts once
  const lap = Math.floor(i / KELLY.length);
  if (lap) c.offsetHSL(0, 0, lap % 2 ? 0.18 : -0.12);
  return c;
}
function heat(w) { return new THREE.Color().setHSL(0.66 * (1 - w), 0.9, 0.25 + 0.3 * w); }

function applyMode() {
  renderer.toneMapping = opt.mode === 'shaded' ? THREE.NeutralToneMapping : THREE.NoToneMapping;
  renderer.toneMappingExposure = 1.05 * look.exposure;
  people?.show(opt.mode === 'shaded' && look.textures);
  model.traverse((o) => {
    if (!o.isMesh || o.userData.look) return;
    const col = o.geometry.getAttribute('color');
    const orig = origColors.get(o);
    o.material.wireframe = opt.mode === 'wire';
    const see = opt.mode === 'bones' || opt.mode === 'colliders' || opt.mode === 'sockets';
    const own = o.material.userData.surface; // glass (material opacity below 1) stays see-through in every view
    o.material.transparent = see || !!own?.glass; o.material.opacity = see ? 0.35 : own?.opacity ?? 1;
    o.material.depthWrite = !see && !own?.glass;
    // weights view: plain matte surface so the weight colours read; every other view: the GLB's own surface
    const sf = o.material.userData.surface, plainSurface = opt.mode === 'weights', noMaps = plainSurface || !look.textures; // (Materials: show textures off)
    if (sf) {
      for (const k of ['map', 'metalnessMap', 'roughnessMap', 'aoMap', 'emissiveMap']) o.material[k] = noMaps ? null : sf[k];
      if (sf.normalMap === undefined) sf.normalMap = o.material.normalMap;
      o.material.normalMap = noMaps ? null : sf.normalMap;
      o.material.metalness = plainSurface ? 0 : sf.metalness; o.material.roughness = plainSurface ? 0.8 : sf.roughness;
      o.material.envMap = plainSurface ? null : sf.envMap;
      o.material.emissive.copy(plainSurface ? new THREE.Color(0) : sf.emissive);
      o.material.needsUpdate = true;
    }
    if (opt.mode !== 'weights' || !o.isSkinnedMesh) { col.copy(orig); col.needsUpdate = true; return; }
    const si = o.geometry.getAttribute('skinIndex'), sw = o.geometry.getAttribute('skinWeight');
    const target = opt.bone ? o.skeleton.bones.findIndex((b) => b.name === SAN(opt.bone)) : -1;
    const c = new THREE.Color();
    for (let i = 0; i < col.count; i++) {
      c.setRGB(0, 0, 0);
      if (target >= 0) {
        let w = 0; for (let k = 0; k < 4; k++) if (si.getComponent(i, k) === target) w += sw.getComponent(i, k);
        c.copy(heat(w)).convertSRGBToLinear();
      } else {
        for (let k = 0; k < 4; k++) { const w = sw.getComponent(i, k); if (w) c.add(boneColor(si.getComponent(i, k)).multiplyScalar(w)); }
        c.convertSRGBToLinear();
      }
      col.setXYZ(i, c.r, c.g, c.b);
    }
    col.needsUpdate = true;
  });
  if (boneLines) { scene.remove(boneLines); boneLines = null; }
  if (opt.mode === 'bones' || opt.labels) buildBoneLines();
  for (const w of colliderWires) w.visible = opt.mode === 'colliders';
  for (const ax of socketGizmos) ax.visible = opt.mode === 'bones' || opt.mode === 'sockets';
  document.querySelectorAll('[data-mode]').forEach((b) => b.classList.toggle('on', b.dataset.mode === opt.mode));
  document.getElementById('bonerow').hidden = opt.mode !== 'weights';
}

function buildBoneLines() {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(summary.bones.length * 6), 3));
  boneLines = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: '#ffcc55', depthTest: false, transparent: true }));
  boneLines.renderOrder = 10; boneLines.visible = opt.mode === 'bones';
  scene.add(boneLines);
}
const tmpV = new THREE.Vector3();
function boneEnds() {
  if (!skel) return [];
  model.updateMatrixWorld(true);
  return summary.bones.map((sb) => {
    const b = skel.bones.find((x) => x.name === SAN(sb.name));
    if (!b) return null;
    const head = b.getWorldPosition(new THREE.Vector3());
    const tail = (sb.tailLocal ? new THREE.Vector3(...sb.tailLocal) : new THREE.Vector3(sb.tail[0] - sb.head[0], sb.tail[1] - sb.head[1], sb.tail[2] - sb.head[2])).applyMatrix4(b.matrixWorld);
    return { name: sb.name, head, tail };
  }).filter(Boolean);
}
function updateBoneLines() {
  if (!boneLines) return;
  const arr = boneLines.geometry.attributes.position.array;
  boneEnds().forEach((e, i) => { arr.set([e.head.x, e.head.y, e.head.z, e.tail.x, e.tail.y, e.tail.z], i * 6); });
  boneLines.geometry.attributes.position.needsUpdate = true;
}

// the light of the clip that is on (glow_clip), before each picture
function glowNow() { if (!glow?.materials.length && !glow?.lamps.length) return; const on = Object.entries(actions).find(([, a]) => a.isScheduled()); glow.update(on?.[0], on ? on[1].time : 0); }
// one contact-sheet cell's pose: that clip at that time (or the bind pose)
function poseCell(cell) {
  for (const a of Object.values(actions)) a.stop();
  const a = actions[cell.clip];
  if (a) { a.play(); mixer.setTime(Math.min(cell.t || 0, Math.max(0, a.getClip().duration - 1e-4))); } else if (skel) restPose();
  applyMorphs(); applyKid();
}
function applyClip() {
  for (const a of Object.values(actions)) a.stop();
  if (opt.clip && actions[opt.clip]) {
    const a = actions[opt.clip];
    a.setLoop(playback.loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity); a.clampWhenFinished = true; a.paused = false; a.enabled = true; // (the playback bar's loop switch)
    a.play();
    // t = the clip's end must show its LAST pose (setTime wraps a repeating action back to frame 0)
    mixer.setTime(Math.min(opt.t ?? 0, Math.max(0, a.getClip().duration - 1e-4)));
  } else if (skel) restPose();
  applyKid(); // (skel.pose() puts every bone's scale back to 1)
}

function perpFrame(d) {
  const ref = Math.abs(d.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
  const u = new THREE.Vector3().crossVectors(d, ref).normalize();
  return [u, new THREE.Vector3().crossVectors(d, u)];
}
function applyFlex() {
  if (!opt.flex || !skel) return;
  const sb = summary.bones.find((b) => b.name === opt.flex), b = skel.bones.find((x) => x.name === SAN(opt.flex));
  if (!sb || !b) return;
  if (sb.joint?.type === 'hinge') { // a hinge only turns about its own axis (set_joint)
    b.quaternion.setFromAxisAngle(new THREE.Vector3(...sb.joint.axisWorld), (opt.deg * Math.PI) / 180);
    return;
  }
  if (sb.joint?.type === 'slide') { b.position.add(new THREE.Vector3(...sb.joint.axisWorld).multiplyScalar(opt.deg)); return; }
  const d = new THREE.Vector3(sb.tail[0] - sb.head[0], sb.tail[1] - sb.head[1], sb.tail[2] - sb.head[2]).normalize();
  const [u, w] = perpFrame(d);
  const axis = [u, w, d][opt.axis] || u;
  b.quaternion.setFromAxisAngle(axis, (opt.deg * Math.PI) / 180);
}

// The focus region in the CURRENT pose: the skin the focus bones dominate (so a flexed claw stays in frame), else
// the box the server resolved (shapes, parts, points), padded a little.
// the box the model sweeps through during the current clip (9 samples), leaving the pose where it was
function clipBox() {
  const a = actions[opt.clip], out = new THREE.Box3();
  if (!a) return out;
  const D = a.getClip().duration;
  for (let k = 0; k <= 8; k++) { mixer.setTime(Math.min((D * k) / 8, Math.max(0, D - 1e-4))); model.updateMatrixWorld(true); out.union(new THREE.Box3().setFromObject(model, true)); }
  mixer.setTime(Math.min(opt.t ?? 0, Math.max(0, D - 1e-4)));
  model.updateMatrixWorld(true);
  return out;
}
function focusBox() {
  let box = null;
  if (opt.fbones.length && skel) {
    model.updateMatrixWorld(true);
    const want = new Set(opt.fbones.map(SAN));
    const v = new THREE.Vector3(), b = new THREE.Box3();
    model.traverse((o) => {
      if (!o.isSkinnedMesh) return;
      const ids = new Set(o.skeleton.bones.map((x, i) => (want.has(x.name) ? i : -1)).filter((i) => i >= 0));
      if (!ids.size) return;
      const si = o.geometry.getAttribute('skinIndex'), sw = o.geometry.getAttribute('skinWeight');
      for (let i = 0; i < si.count; i++) {
        let w = 0; for (let k = 0; k < 4; k++) if (ids.has(si.getComponent(i, k))) w += sw.getComponent(i, k);
        if (w < 0.5) continue;
        o.getVertexPosition(i, v); v.applyMatrix4(o.matrixWorld); b.expandByPoint(v);
      }
    });
    if (!b.isEmpty()) box = b;
  }
  if (!box && opt.fbox?.length === 6) box = new THREE.Box3(new THREE.Vector3(...opt.fbox.slice(0, 3)), new THREE.Vector3(...opt.fbox.slice(3)));
  if (box) box.expandByScalar(Math.max(0.005, box.getSize(new THREE.Vector3()).length() * 0.06));
  return box;
}

// a focus on a contact sheet: each tile centres on the region in ITS pose (it moves from pose to pose), all tiles at
// the largest one's size so they compare
function oneScale(boxes) {
  if (!boxes.every(Boolean)) return [];
  const size = boxes.reduce((a, b) => a.max(b.getSize(new THREE.Vector3())), new THREE.Vector3());
  return boxes.map((b) => new THREE.Box3().setFromCenterAndSize(b.getCenter(new THREE.Vector3()), size));
}

// A camera at yaw/pitch around the frame box, pulled back exactly far enough that every box corner fits
// (then `zoom` times closer). pitch 90 = looking straight down with the character's front at the bottom.
const TURN = [['front', 0, 3], ['right', -90, 3], ['back', 180, 3], ['3/4', -35, 12]];
const AXES = [['front', 0, 3], ['right', -90, 3], ['top', 0, 90], ['under', 0, -90]];
// Depth range from the viewing distance. A fixed near plane of 1 cm or less leaves the depth buffer only millimetres of
// resolution at vehicle distance, so thin raised panels z-fight into sawteeth.
function fitDepth(c, d) { c.near = Math.max(0.002, d * 0.04); c.far = Math.max(100, d * 25); c.updateProjectionMatrix(); }
function camFor(yawDeg, pitchDeg, aspect) {
  const c = new THREE.PerspectiveCamera(30, aspect, 0.001, 100);
  const B = frameBox || new THREE.Box3(frame.center.clone().subScalar(1), frame.center.clone().addScalar(1));
  const center = B.getCenter(new THREE.Vector3());
  const y = THREE.MathUtils.degToRad(yawDeg), p = THREE.MathUtils.degToRad(Math.max(-89.9, Math.min(89.9, pitchDeg)));
  const dir = new THREE.Vector3(Math.sin(y) * Math.cos(p), Math.sin(p), Math.cos(y) * Math.cos(p));
  const up = Math.abs(pitchDeg) > 80 ? new THREE.Vector3(-Math.sin(y), 0, -Math.cos(y)) : new THREE.Vector3(0, 1, 0);
  const fwd = dir.clone().negate(), right = new THREE.Vector3().crossVectors(fwd, up).normalize(), u = new THREE.Vector3().crossVectors(right, fwd);
  const tv = Math.tan(THREE.MathUtils.degToRad(15)), th = tv * aspect;
  let d = 0.01;
  for (const x of [B.min.x, B.max.x]) for (const yy of [B.min.y, B.max.y]) for (const z of [B.min.z, B.max.z]) {
    const q = new THREE.Vector3(x, yy, z).sub(center);
    d = Math.max(d, q.dot(dir) + Math.max(Math.abs(q.dot(right)) / th, Math.abs(q.dot(u)) / tv));
  }
  d = (d * 1.04) / Math.max(0.05, opt.zoom || 1);
  c.position.copy(center).addScaledVector(dir, d);
  // a focus on a small part at zoom pulls the camera inside a bigger neighbour (a headrest at zoom 2 sat inside the back,
  // and the picture was the inside of the back): with a focus, step the camera out along its ray until it is outside the
  // whole model, so no part is between it and the inside of another
  // (the stop line is 4% of the model's size past its box: a camera stopped on the face clips that face at the near plane)
  if ((opt.fbox?.length === 6 || opt.fbones?.length) && frame.box) {
    const out = frame.box.clone().expandByScalar(frame.size * 0.04);
    for (let k = 0; k < 400 && out.containsPoint(c.position); k++) c.position.addScaledVector(dir, Math.max(0.002, frame.size * 0.01));
    d = c.position.distanceTo(center);
  }
  c.up.copy(up); c.lookAt(center);
  fitDepth(c, d);
  if (opt.cut) cutAway(c, B, dir, d);
  return c;
}
// render {cut}: a section view. The plane goes through a focus POINT (cutat), just in front of a focused part or bone
// (all of it stays), or through the middle of the model. A plane in front of the whole model would cut nothing and the
// picture came back whole without a word, so it then moves to the middle of the focus, else of the model.
function cutAway(c, B, dir, d) {
  const along = (p) => c.position.clone().sub(p).dot(dir); // metres from the camera, along the view
  const nearest = (b) => { let n = Infinity; for (const x of [b.min.x, b.max.x]) for (const y of [b.min.y, b.max.y]) for (const z of [b.min.z, b.max.z]) n = Math.min(n, along(new THREE.Vector3(x, y, z))); return n; };
  let near = d;
  if (opt.cutat) near = along(new THREE.Vector3(...opt.cutat));
  else if (opt.fbones.length || opt.fbox?.length === 6) near = Math.min(near, nearest(B));
  if (frame.box) {
    const front = nearest(frame.box) + frame.size * 0.02;
    if (near <= front) near = d;
    if (near <= front) near = along(frame.center);
  }
  c.near = Math.max(0.002, near); c.updateProjectionMatrix();
}
function singleView() {
  const pre = PRESET[opt.view];
  const yaw = opt.yawSet ? opt.yaw : pre ? pre[0] : -30;
  return [yaw, opt.pitch ?? (pre ? pre[1] : 8)];
}
function setCamera() {
  const [yaw, pitch] = singleView();
  const c = camFor(yaw, pitch, viewWidth() / viewHeight());
  cam.position.copy(c.position); cam.up.copy(c.up); controls.target.copy(frameBox ? frameBox.getCenter(new THREE.Vector3()) : frame.center); controls.update();
}

function drawLabels(camera, x0, y0, w, h) {
  if (!model || (!opt.labels && opt.mode !== 'sockets')) return;
  lx.font = '11px system-ui'; lx.textBaseline = 'middle';
  if (opt.labels) for (const e of boneEnds()) {
    const p = e.head.clone().lerp(e.tail, 0.5).project(camera);
    if (p.z > 1) continue;
    const sx = x0 + (p.x * 0.5 + 0.5) * w, sy = y0 + (1 - (p.y * 0.5 + 0.5)) * h;
    lx.fillStyle = '#000a'; const tw = lx.measureText(e.name).width;
    lx.fillRect(sx - 2, sy - 7, tw + 4, 14); lx.fillStyle = '#ffd27a'; lx.fillText(e.name, sx, sy);
  }
  if (opt.mode !== 'sockets' && !(opt.mode === 'bones' && opt.labels)) return;
  const v = new THREE.Vector3();
  for (const ax of socketGizmos) {
    const p = ax.getWorldPosition(v).project(camera);
    if (p.z > 1) continue;
    const name = ax.parent.userData.socket.name, sx = x0 + (p.x * 0.5 + 0.5) * w + 4, sy = y0 + (1 - (p.y * 0.5 + 0.5)) * h - 9;
    lx.fillStyle = '#000a'; const tw = lx.measureText(name).width;
    lx.fillRect(sx - 2, sy - 7, tw + 4, 14); lx.fillStyle = '#9fe0ff'; lx.fillText(name, sx, sy);
  }
}

function render() {
  const W = viewWidth(), H = viewHeight();
  renderer.setSize(W, H, false); canvas.style.width = W + 'px'; canvas.style.height = H + 'px';
  lc.width = W * devicePixelRatio; lc.height = H * devicePixelRatio; lc.style.width = W + 'px'; lc.style.height = H + 'px';
  lx.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0); lx.clearRect(0, 0, W, H);
  if (boneLines) { boneLines.visible = opt.mode === 'bones'; updateBoneLines(); }
  if (opt.sheet.length) {
    // contact sheet: clips x times x views in one image
    const n = opt.sheet.length, cols = opt.cols || Math.ceil(Math.sqrt(n)), rows = Math.ceil(n / cols), cw = W / cols, ch = H / rows;
    renderer.setScissorTest(true);
    opt.sheet.forEach((cell, i) => {
      const x = (i % cols) * cw, y = Math.floor(i / cols) * ch, pre = PRESET[cell.view] || PRESET['3/4'];
      poseCell(cell); model.updateMatrixWorld(true);
      if (boneLines && opt.mode === 'bones') updateBoneLines();
      const whole = frameBox;
      if (sheetFocus[i]) frameBox = sheetFocus[i];
      const c = camFor(pre[0], opt.pitch != null && Math.abs(pre[1]) < 80 ? opt.pitch : pre[1], cw / ch);
      frameBox = whole;
      fromBelow(pre[1] < -30);
      renderer.setViewport(x, H - y - ch, cw, ch); renderer.setScissor(x, H - y - ch, cw, ch);
      glowNow(); renderer.render(scene, c);
      drawLabels(c, x, y, cw, ch);
      lx.fillStyle = '#fff9'; lx.font = 'bold 12px system-ui'; lx.textBaseline = 'middle';
      lx.fillText(`${cell.clip || 'bind'}${cell.clip ? ` t=${+cell.t.toFixed(3)}` : ''}  ${cell.view}`, x + 8, y + 14);
    });
    renderer.setScissorTest(false);
    lx.strokeStyle = '#0008'; lx.beginPath();
    for (let k = 1; k < cols; k++) { lx.moveTo(k * cw, 0); lx.lineTo(k * cw, H); }
    for (let k = 1; k < rows; k++) { lx.moveTo(0, k * ch); lx.lineTo(W, k * ch); }
    lx.stroke();
  } else if (opt.views === 4) {
    renderer.setScissorTest(true);
    const hw = W / 2, hh = H / 2;
    (opt.quad === 'axes' ? AXES : TURN).forEach(([label, yaw, pitch0], i) => {
      const x = (i % 2) * hw, y = Math.floor(i / 2) * hh;
      const pitch = Math.abs(pitch0) > 80 || opt.pitch == null ? pitch0 : opt.pitch;
      const c = camFor(yaw, pitch, hw / hh);
      fromBelow(pitch < -30);
      renderer.setViewport(x, H - y - hh, hw, hh); renderer.setScissor(x, H - y - hh, hw, hh);
      glowNow(); renderer.render(scene, c);
      drawLabels(c, x, y, hw, hh);
      lx.fillStyle = '#fff9'; lx.font = 'bold 12px system-ui'; lx.fillText(label, x + 8, y + 16);
    });
    renderer.setScissorTest(false);
    lx.strokeStyle = '#0008'; lx.beginPath(); lx.moveTo(W / 2, 0); lx.lineTo(W / 2, H); lx.moveTo(0, H / 2); lx.lineTo(W, H / 2); lx.stroke();
  } else {
    cam.aspect = W / H; fitDepth(cam, cam.position.distanceTo(controls.target));
    const rel = cam.position.clone().sub(controls.target);
    fromBelow(rel.y < -0.5 * rel.length()); // looking up from more than 30 deg below
    if (opt.cut && frameBox) cutAway(cam, frameBox, rel.clone().normalize(), rel.length());
    renderer.setViewport(0, 0, W, H);
    glowNow(); renderer.render(scene, cam);
    drawLabels(cam, 0, 0, W, H);
  }
}

function loop() {
  requestAnimationFrame(loop);
  const dt = Math.min(0.1, clock.getDelta()); // a long stall (tab hidden, slow load) is one step, not a jump
  if (opt.play && mixer) { mixer.update(dt * playback.speed); applyKid(); if (Object.keys(opt.morph).length) applyMorphs(); }
  if (controls.autoRotate) controls.update(dt);
  if (watch.active) watch.frame(); // (the build being drawn: before the first model there is nothing else to draw)
  if (model || watch.active) render();
  if (model && opt.play) syncTransport();
}

// ---------- UI: the side panel, the playback bar, the top bar, keys ----------
const $id = (id) => document.getElementById(id);
const store = {
  get: (k, d) => { try { const v = localStorage.getItem('rf.viewer.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set: (k, v) => { try { localStorage.setItem('rf.viewer.' + k, JSON.stringify(v)); } catch {} },
};
// the URL keeps what is on show, so a reload or a shared link opens the same view (headless renders keep theirs)
function syncUrl() {
  if (!opt.hud) return;
  const u = new URLSearchParams();
  if (source?.kind === 'glb') { if (source.url) u.set('glb', source.url); } else if (opt.doc) u.set('doc', opt.doc);
  if (opt.mode !== 'shaded') u.set('mode', opt.mode);
  if (opt.mode === 'weights' && opt.bone) u.set('bone', opt.bone);
  if (opt.clip) u.set('clip', opt.clip);
  if (opt.play) u.set('play', '1');
  if (opt.view) u.set('view', opt.view);
  if (opt.views === 4) u.set('views', '4');
  if (opt.labels) u.set('labels', '1');
  for (const k of ['lod', 'rig', 'vertices', 'textures']) if (opt[k]) u.set(k, opt[k]);
  if (opt.kid) u.set('kid', String(opt.kid));
  if (Q.get('watch')) u.set('watch', Q.get('watch'));
  history.replaceState(null, '', '?' + u);
}

function fillUI() {
  const clips = Object.keys(actions);
  $id('bone').replaceChildren(new Option('every bone, by colour', ''), ...(summary?.bones || []).map((b) => new Option(b.name, b.name, false, b.name === opt.bone)));
  $id('clip').replaceChildren(new Option('rest pose', ''), ...clips.map((c) => new Option(`${c} · ${actions[c].getClip().duration.toFixed(2)} s`, c, false, c === opt.clip)));
  $id('clip').value = opt.clip && actions[opt.clip] ? opt.clip : '';
  $id('transport').classList.toggle('none', !clips.length);
  $id('v1').classList.toggle('on', opt.views === 1);
  $id('v4').classList.toggle('on', opt.views === 4);
  $id('lbl').checked = opt.labels;
  syncTransport();
}
// ---------- playback bar: clip, play / pause, scrub, time, speed, loop (URL speed=, loop=0)
const playback = { speed: Number(Q.get('speed')) || 1, loop: Q.get('loop') !== '0' };
let scrubbing = false;
function syncTransport() {
  if (!opt.hud) return;
  const a = opt.clip && actions[opt.clip], D = a ? a.getClip().duration : 0, t = a ? Math.min(a.time, D) : 0, s = $id('scrub');
  s.disabled = !a; s.max = String(D || 1);
  if (!scrubbing) s.value = String(t);
  $id('ttime').textContent = a ? `${t.toFixed(2)} / ${D.toFixed(2)} s` : 'rest pose';
  const p = $id('play'); p.textContent = opt.play ? '❚❚' : '▶'; p.classList.toggle('on', opt.play); p.setAttribute('aria-label', opt.play ? 'Pause' : 'Play');
}
function reframeClip() { const b = opt.clip ? clipBox().union(frame.box) : frame.box; frameBox = focusBox() || b; fitLights(b); setCamera(); }
function togglePlay() {
  const names = Object.keys(actions);
  if (!names.length) return;
  opt.play = !opt.play;
  if (!opt.clip || !actions[opt.clip]) { opt.clip = names[0]; opt.t = null; applyClip(); fillUI(); reframeClip(); }
  const a = actions[opt.clip], D = a.getClip().duration;
  if (opt.play && (a.paused || a.time >= D - 1e-3)) { a.paused = false; a.enabled = true; if (a.time >= D - 1e-3) mixer.setTime(0); } // (a clip played once to its end starts again)
  clock.getDelta(); syncTransport(); syncUrl();
}
$id('play').onclick = togglePlay;
$id('clip').onchange = (e) => { opt.clip = e.target.value; opt.t = null; applyClip(); reframeClip(); syncTransport(); syncUrl(); };
$id('scrub').oninput = (e) => {
  const a = actions[opt.clip]; if (!a) return;
  scrubbing = true; opt.play = false; a.paused = false; a.enabled = true;
  opt.t = Number(e.target.value);
  mixer.setTime(Math.min(opt.t, Math.max(0, a.getClip().duration - 1e-4)));
  applyKid(); applyMorphs(); syncTransport();
};
$id('scrub').onchange = () => { scrubbing = false; syncUrl(); };
{
  const sp = $id('speed');
  if (![...sp.options].some((o) => Number(o.value) === playback.speed)) sp.append(new Option(`${playback.speed}×`, String(playback.speed)));
  sp.value = String(playback.speed);
  sp.onchange = () => { playback.speed = Number(sp.value); };
  $id('loop').checked = playback.loop;
  $id('loop').onchange = (e) => { playback.loop = e.target.checked; const a = actions[opt.clip]; if (a) { a.setLoop(playback.loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity); a.clampWhenFinished = true; } };
}

// ---------- display modes, layout, LOD
function setMode(m) { opt.mode = m; applyMode(); syncUrl(); }
document.querySelectorAll('[data-mode]').forEach((b) => { b.dataset.title = b.title; b.onclick = () => setMode(b.dataset.mode); });
$id('bone').onchange = (e) => { opt.bone = e.target.value; setMode('weights'); };
// what this model has: modes it can't show are greyed out, saying why
function capsUI() {
  const has = { weights: !!skel, bones: !!skel && summary.bones.length > 0, colliders: loaded.colliders > 0, sockets: loaded.sockets > 0 };
  const why = { weights: 'no skinned mesh (nothing is moved by bones)', bones: 'no skinned skeleton', colliders: 'no colliders (add_colliders makes them)', sockets: 'no sockets (add_socket makes them)' };
  document.querySelectorAll('[data-mode]').forEach((b) => {
    const m = b.dataset.mode, off = m in has && !has[m];
    b.disabled = off; b.title = off ? `${b.dataset.title}\n\nThis model has ${why[m]}.` : b.dataset.title;
  });
  $id('lbl').disabled = !has.bones;
}
$id('v1').onclick = () => { opt.views = 1; fillUI(); syncUrl(); };
$id('v4').onclick = () => { opt.views = 4; fillUI(); syncUrl(); };
$id('lbl').onchange = (e) => { opt.labels = e.target.checked; if (opt.labels && !boneLines) buildBoneLines(); syncUrl(); };

// ---------- versions: Full / LOD1... / Proxy, and the export variants (rig, vertices, textures), one view flipped in place
function fillVersions() {
  const vi = versionInfo, n = glbLods ? glbLods.levels.size : vi?.levelCount || 0, row = $id('lodrow'), box = $id('lods');
  row.hidden = !n;
  const levels = vi?.lods?.levels || [];
  box.innerHTML = '';
  for (let i = 0; i <= n; i++) {
    const L = levels.find((x) => x.level === i), b = document.createElement('button');
    b.textContent = !i ? 'Full' : vi?.proxyLevel === i ? 'Proxy' : `LOD${i}`;
    b.title = `${!i ? 'the full mesh (LOD0)' : `LOD${i}: a simpler copy for further away`}${L ? `: ${L.tris} tris${L.deviation ? `, up to ${fmtLen(L.deviation.max)} off` : ''}` : ''}  ([ and ] step through the levels)`;
    b.classList.toggle('on', i === opt.lod);
    b.onclick = () => setVersion({ lod: i });
    box.append(b);
  }
  // no add_lods in the doc: the levels preview the default ones (0.5, 0.25, 0.1); add_lods puts them in the export
  if (vi?.lodPreview) { const t = document.createElement('span'); t.className = 'lodnote'; t.textContent = 'preview'; t.title = 'This doc has no add_lods op: these are the default levels (50%, 25%, 10% of the triangles), made for the viewer only. add_lods writes them into the export.'; box.append(t); }
  if (source?.kind === 'glb') return;
  const own = summary?.settings || {};
  const sel = (id, values, cur, docVal) => {
    const s = $id(id);
    s.replaceChildren(new Option(`${docVal} (the doc's own)`, ''), ...values.filter((v) => v !== docVal).map((v) => new Option(v, v, false, v === cur)));
  };
  sel('rigsel', ['skinned', 'rigid', 'static'], opt.rig, own.rig || 'skinned');
  sel('vtxsel', ['keep', 'weld', 'flat'], opt.vertices, own.vertices || 'keep');
  $id('texsel').value = opt.textures || '';
}
async function setVersion(ch) {
  if (source?.kind === 'glb') return showLocalLod(ch.lod ?? 0);
  const prev = { lod: opt.lod, rig: opt.rig, vertices: opt.vertices, textures: opt.textures };
  Object.assign(opt, ch);
  const own = summary?.settings || {};
  if (opt.rig === (own.rig || 'skinned')) opt.rig = ''; // the doc's own setting = no override
  if (opt.vertices === (own.vertices || 'keep')) opt.vertices = '';
  syncUrl();
  toast('Loading that version…', { ms: 60000 });
  try { await loadDoc(opt.doc, { keep: true }); toast(''); }
  catch (e) { Object.assign(opt, prev); fillVersions(); toast(e.message, { error: true }); }
}
$id('rigsel').onchange = (e) => setVersion({ rig: e.target.value });
$id('vtxsel').onchange = (e) => setVersion({ vertices: e.target.value });
$id('texsel').onchange = (e) => setVersion({ textures: e.target.value });

// ---------- camera presets, reset, turn around
const VIEWS = ['front', 'back', 'left', 'right', '3/4', 'top', 'under'];
function markView(v = opt.view) { document.querySelectorAll('[data-view]').forEach((b) => b.classList.toggle('on', b.dataset.view === v)); }
function setView(v) {
  opt.view = v; opt.yawSet = false; opt.pitch = null;
  if (opt.views === 4) { opt.views = 1; fillUI(); }
  setCamera(); markView(); syncUrl();
}
function resetCamera() {
  opt.view = opt.view0; opt.yawSet = Q.has('yaw'); opt.pitch = Q.has('pitch') ? Number(Q.get('pitch')) : null;
  frameBox = focusBox() || (opt.clip ? clipBox().union(frame.box) : frame.box) || frameBox;
  setCamera(); markView(); syncUrl();
}
document.querySelectorAll('[data-view]').forEach((b) => (b.onclick = () => setView(b.dataset.view)));
$id('camreset').onclick = resetCamera;
controls.addEventListener('start', () => markView('')); // (turned by hand: no preset is exact any more)
controls.autoRotateSpeed = 1.5;
$id('autoturn').onchange = (e) => { controls.autoRotate = e.target.checked; };

// ---------- scene: background, lighting, brightness, floor (kept in this browser; headless renders use the defaults)
const BGS = [['#2a2e36', 'Dark (default)'], ['#454a54', 'Slate'], ['#80858e', 'Grey'], ['#d9dbde', 'Light'], ['#ffffff', 'White'], ['#000000', 'Black']];
const LIGHTS = {
  studio: { hemi: 1.4, sun: 2.6, fill: 0.7, rim: 0.9, shadow: 0.38, env: 0.45 },
  soft: { hemi: 2.1, sun: 1.1, fill: 0.9, rim: 0.4, shadow: 0.2, env: 0.6 },
  flat: { hemi: 3.2, sun: 0, fill: 0, rim: 0, shadow: 0, env: 0.8 },
  dramatic: { hemi: 0.35, sun: 4.2, fill: 0.05, rim: 2.2, shadow: 0.55, env: 0.25 },
  dark: { hemi: 0.012, sun: 0, fill: 0, rim: 0.1, shadow: 0, env: 0.008 }, // (render dark:true: only what shines by itself, and a thread of rim light for the outline)
};
function applyLook() {
  scene.background = new THREE.Color(look.bg);
  const L = LIGHTS[look.light] || LIGHTS.studio;
  hemi.intensity = L.hemi; sun.intensity = L.sun; fill.intensity = L.fill; rim.intensity = L.rim; scene.environmentIntensity = L.env;
  floor.material.opacity = L.shadow; sun.castShadow = L.sun > 0;
  grid.visible = look.grid; floor.visible = look.shadow;
  renderer.toneMappingExposure = 1.05 * look.exposure;
}
function initScene() {
  Object.assign(look, store.get('look', {}), { textures: true });
  const box = $id('bgs');
  const pick = (c) => { look.bg = c; applyLook(); store.set('look', look); for (const b of box.querySelectorAll('button')) b.classList.toggle('on', b.dataset.c === c); $id('bgc').value = c; };
  for (const [c, name] of BGS) { const b = document.createElement('button'); b.dataset.c = c; b.title = name; b.style.background = c; b.setAttribute('aria-label', name); b.onclick = () => pick(c); box.append(b); }
  const ci = document.createElement('input'); ci.type = 'color'; ci.id = 'bgc'; ci.title = 'Any colour'; ci.oninput = () => pick(ci.value); box.append(ci);
  pick(look.bg);
  const save = () => { store.set('look', look); applyLook(); };
  $id('light').value = look.light; $id('light').onchange = (e) => { look.light = e.target.value; save(); };
  const ex = $id('expo'), exv = $id('expov');
  ex.value = look.exposure; exv.textContent = `${Math.round(look.exposure * 100)}%`;
  ex.oninput = () => { look.exposure = Number(ex.value); exv.textContent = `${Math.round(look.exposure * 100)}%`; save(); };
  $id('gridon').checked = look.grid; $id('gridon').onchange = (e) => { look.grid = e.target.checked; save(); };
  $id('shadowon').checked = look.shadow; $id('shadowon').onchange = (e) => { look.shadow = e.target.checked; save(); };
  $id('texon').onchange = (e) => { look.textures = e.target.checked; if (model) applyMode(); };
  applyLook();
}

// ---------- materials, blend shapes, title, which advanced tools apply
let lit = [];
function highlight(meshes) {
  for (const o of lit) o.material.emissive.copy(o.userData.emissiveBack);
  lit = [];
  for (const o of meshes || []) { o.userData.emissiveBack = o.material.emissive.clone(); o.material.emissive.set('#6a4a12'); lit.push(o); }
}
function setMorph(k, w) {
  if (w) opt.morph[k] = w; else delete opt.morph[k]; // (0: back to what clips do)
  model.traverse((o) => { const i = o.morphTargetDictionary?.[k]; if (i != null) o.morphTargetInfluences[i] = w; });
}
function setTitle() {
  $id('t-name').textContent = source.name;
  const k = $id('t-kind'); k.hidden = false; k.className = 'badge ' + source.kind;
  k.textContent = { doc: 'Rig Forge doc', preview: 'doc from a file · not saved', glb: source.file?.toLowerCase().endsWith('.gltf') ? 'glTF file' : 'GLB file' }[source.kind];
  k.title = { doc: `models/${source.name}.rig.json: built by Rig Forge from its ops`, preview: 'Built by Rig Forge from a file on your computer; not in your models folder until you save it', glb: 'A finished model file, shown exactly as it is (no Rig Forge doc behind it)' }[source.kind];
  $id('t-note').textContent = source.kind === 'glb' && !source.url ? 'from your computer' : source.kind === 'glb' ? 'exported file' : '';
  $id('savedoc').hidden = source.kind !== 'preview';
}
function toolsFor() {
  const k = source.kind;
  $id('t-edit').hidden = k !== 'doc'; $id('unfold').hidden = k !== 'doc';
  $id('t-build').hidden = k === 'glb'; $id('t-export').hidden = k === 'glb'; $id('t-ops').hidden = k === 'glb';
  if (k !== 'doc') $id('unfold').open = false;
  const n = $id('advnote'); n.hidden = k === 'doc';
  n.textContent = k === 'glb' ? 'A GLB file is shown as it is. Editing, paint templates, rebuilding and export variants work on Rig Forge docs (.rig.json).'
    : 'This doc came from a file and is not in your models folder yet: "Save to my models" in the top bar turns on editing and paint templates.';
  $id('runcheck').hidden = k === 'glb';
  $id('checknote').textContent = k === 'glb' ? '' : 'skin, overlaps, clips: a score out of 100';
  $id('problems').textContent = '';
}
function panelsFor() {
  $id('empty').hidden = true;
  setTitle(); toolsFor(); capsUI(); markView();
  fillMaterials(model, { highlight });
  fillMorphs(model, opt.morph, setMorph);
}

// ---------- opening: the list, Open file… / drop, ?glb=
const busy = (t) => toast(t, { ms: 120000 });
function freshPose() { opt.clip = ''; opt.t = null; opt.play = false; }
async function openEntry(key) {
  if (!key) return;
  if (key.startsWith('glb:')) { const file = key.slice(4); return openGlbUrl(`/api/glbfile/${encodeURIComponent(file)}`, { name: file.replace(/\.glb$/i, ''), file, key }); }
  if (key === opt.doc && source?.kind !== 'glb') return;
  opt.doc = key; opt.lod = 0; opt.rig = ''; opt.vertices = ''; opt.textures = ''; freshPose();
  showDoc(previewDocs.has(key) ? '' : key);
  busy(`Opening ${key}…`);
  try { await loadDoc(key); toast(''); } catch (e) { toast(e.message, { error: true }); }
  syncUrl();
}
async function openGlbUrl(url, meta) {
  busy(`Loading ${meta.name}…`);
  try {
    const r = await fetch(url);
    if (!r.ok) throw new Error(`can't load ${url} (${r.status})`);
    const buf = await r.arrayBuffer();
    freshPose();
    await loadGlb(buf, { ...meta, url, bytes: buf.byteLength });
    showDoc(meta.key || ''); toast('');
  } catch (e) { toast(`${meta.name}: ${e.message}`, { error: true }); if (!opt.hud) throw e; }
  syncUrl();
}
async function openFile(f) {
  if (f.kind === 'glb') {
    busy(`Loading ${f.name}…`); freshPose();
    await loadGlb(f.data, { name: f.name.replace(/\.(glb|gltf)$/i, ''), file: f.name, bytes: f.bytes });
    showDoc(''); syncUrl(); toast(`Opened ${f.name} from your computer`);
    return;
  }
  busy(`Building ${f.name}.rig.json…`);
  const r = await fetch('/api/open', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: f.name, doc: f.doc }) });
  const j = await r.json();
  if (!r.ok || j.error) throw new Error(j.error || `the server said ${r.status}`);
  if (j.preview) previewDocs.add(j.name); else previewDocs.delete(j.name);
  opt.doc = null;
  await openEntry(j.name);
  if (source?.name === j.name) toast(j.preview ? `Built ${f.name}.rig.json from your computer${j.name !== f.name ? ` (as '${j.name}': your models already have a different '${f.name}')` : ''}. It is not in your models until you press "Save to my models".` : `'${j.name}' is already in your models (same ops): opened that.`, { ms: 7000 });
}
$id('savedoc').onclick = async () => {
  const name = source.name, r = await fetch(`/api/doc/${encodeURIComponent(name)}/save`, { method: 'POST' }), j = await r.json();
  if (!r.ok) return toast(j.error, { error: true });
  previewDocs.delete(name); source.kind = 'doc';
  showDoc(name); setTitle(); toolsFor(); showInfo();
  toast(`Saved as ${j.file}`, { ms: 6000 });
};

// ---------- check, kid, builds, edit, paint template
$id('runcheck').onclick = async () => {
  const el = $id('problems'); el.textContent = 'checking…';
  try {
    const r = await (await fetch(`/api/doc/${opt.doc}/check`)).json();
    if (r.error) throw new Error(r.error);
    el.innerHTML = `<div>score <b>${r.score}</b> / 100 · ${r.stats.tris} tris · ${r.stats.verts} verts · height ${r.stats.height} m</div>`;
    for (const p of r.problems) { const d = document.createElement('div'); d.className = p.severity; d.textContent = `${p.severity}: ${p.msg}`; el.append(d); }
  } catch (e) { el.innerHTML = ''; const d = document.createElement('div'); d.className = 'error'; d.textContent = e.message; el.append(d); }
};
// Kid: the button flips between the adult and the last kid amount; the slider sets how far (camera kept, so the size
// change shows against the grid). Edit picks in doc coordinates, so editing shows the adult.
$id('kid').onclick = () => setKid(opt.kid ? 0 : lastKid);
$id('kidamt').oninput = (e) => setKid(Number(e.target.value));
$id('editbtn').addEventListener('click', () => { if (opt.kid) setKid(0); });
$id('editbtn').addEventListener('click', () => queueMicrotask(() => { $id('editbtn').textContent = $id('editbtn').classList.contains('on') ? 'Stop editing' : 'Start editing'; }));
addEventListener('resize', () => { if (model) render(); });
// Builds: watch when slow / always / off (web/watch.js); "Rebuild and watch" builds this doc again and draws it
{
  const ws = $id('watchsel');
  ws.value = watchMode();
  ws.onchange = () => { setWatchMode(ws.value); const u = new URLSearchParams(location.search); if (u.has('watch')) { u.delete('watch'); history.replaceState(null, '', '?' + u); } };
  $id('rewatch').onclick = () => loadDoc(opt.doc, { keep: true, rebuild: true }).catch((e) => toast(e.message, { error: true }));
}
// edit mode (web/edit.js): picks on this view, writes ops, reloads in place
// (reload: the GLB again for the same op hash, e.g. a repainted texture under the same name; the server keys it by the file time)
unfold = initUnfold({ doc: () => opt.doc, reload: () => { for (const k of [...fetched.keys()]) if (k.startsWith(opt.doc + '|')) fetched.delete(k); return loadDoc(opt.doc, { keep: true }); } });
editor = initEdit({
  scene, cam, canvas, opt, render: () => { if (model) render(); },
  get model() { return model; }, get summary() { return summary; }, get frame() { return frame; },
  reload: () => loadDoc(opt.doc, { keep: true }),
  bindPose: () => { freshPose(); if (model) { applyClip(); fillUI(); } },
  // every solid name (the summary lists them per bone past 200 solids): from the op log
  solidNames: () => new Set([...(Array.isArray(summary?.solids) ? summary.solids.map((s) => s.name) : []), ...docOps.filter((o) => o.op === 'add_solid').flatMap((o) => [o.name, ...(o.mirror ? [o.name.replace(/\.L$/, '.R').replace(/\.R$/, '.L')] : [])])]),
});

// ---------- the side panel, its sections, help, keys
function toggleSide() {
  if (matchMedia('(max-width: 700px)').matches) document.body.classList.toggle('sideopen');
  else { document.body.classList.toggle('noside'); store.set('side', !document.body.classList.contains('noside')); }
}
let help = null;
function initChrome() {
  if (store.get('side', true) === false) document.body.classList.add('noside');
  $id('sidetoggle').onclick = toggleSide;
  for (const d of document.querySelectorAll('details.sec')) {
    const k = 'sec.' + d.dataset.sec, v = store.get(k, null);
    if (v != null) d.open = v;
    d.addEventListener('toggle', () => store.set(k, d.open));
  }
  help = initHelp();
  $id('shot').onclick = shoot;
  initScene();
  initOpen((f) => openFile(f));
}
function shoot() { if (!model) return; render(); screenshot(canvas, lc, [source?.name, opt.clip, opt.clip && (mixer ? mixer.time.toFixed(2) + 's' : '')].filter(Boolean).join('_')); }
addEventListener('keydown', (e) => {
  if (!opt.hud || e.ctrlKey || e.metaKey || e.altKey) return;
  const t = e.target, typing = /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) && !['range', 'checkbox', 'color'].includes(t.type);
  if (typing || t.isContentEditable) return;
  if (e.key === 'Escape' && help?.open) return help.close();
  if (e.key === '?') { e.preventDefault(); return help?.toggle(); }
  if (help?.open) return;
  const k = e.key.toLowerCase();
  if (e.key === ' ' && t.tagName !== 'BUTTON') { e.preventDefault(); togglePlay(); }
  else if (/^[1-7]$/.test(e.key)) setView(VIEWS[Number(e.key) - 1]);
  else if (k === 'f') resetCamera();
  else if (k === 'w') setMode(opt.mode === 'wire' ? 'shaded' : 'wire');
  else if (k === 'p') shoot();
  else if (k === 'h') toggleSide();
  else if (['[', ']'].includes(e.key)) {
    const n = glbLods ? glbLods.levels.size : versionInfo?.levelCount || 0, next = Math.max(0, Math.min(n, opt.lod + (e.key === ']' ? 1 : -1)));
    if (n && next !== opt.lod) setVersion({ lod: next });
  }
});

(async () => {
  if (opt.hud) initChrome();
  loop(); // (before the first load: a watched build draws while it runs)
  const docs = await (await fetch('/api/docs')).json();
  const glbs = opt.hud ? await fetch('/api/glbs').then((r) => (r.ok ? r.json() : [])).catch(() => []) : [];
  if (!opt.doc && !opt.glb) opt.doc = docs[0]?.name;
  const glbKey = opt.glb?.startsWith('/api/glbfile/') ? 'glb:' + decodeURIComponent(opt.glb.slice('/api/glbfile/'.length)) : '';
  if (opt.hud) initDocSearch({ docs, glbs, doc: opt.glb ? glbKey : opt.doc, pick: openEntry }); // the Models list + its Find box (web/docsearch.js)
  if (opt.glb) {
    const file = decodeURIComponent(opt.glb.split('?')[0].split('/').pop() || 'model.glb');
    await openGlbUrl(opt.glb, { name: file.replace(/\.(glb|gltf)$/i, ''), file, key: glbKey });
  } else if (!opt.doc) {
    if (opt.hud) { $id('empty').hidden = false; $id('stats').textContent = 'Nothing open.'; }
    window.__rf = { ready: true, empty: true };
    return;
  } else {
    if (opt.hud) busy(`Opening ${opt.doc}…`);
    await loadDoc(opt.doc);
    if (opt.hud) toast('');
  }
  // live reload when the doc changes (AI edits via MCP). Not in headless renders (hud=0): keeps virtual time moving.
  if (!opt.hud) return;
  const es = new EventSource('/api/events');
  es.onmessage = (m) => { const e = JSON.parse(m.data); if (source?.kind === 'doc' && e.doc === opt.doc && e.hash !== summary?.hash) loadDoc(opt.doc, { keep: true }).catch((err) => toast(err.message, { error: true })); }; // (keep: an edit or an AI op doesn't throw the camera back)
})().catch((e) => { $id('stats').textContent = 'Error: ' + e.message; if (opt.hud) toast(e.message, { error: true }); window.__rf = { error: e.message }; document.title = 'error'; });
