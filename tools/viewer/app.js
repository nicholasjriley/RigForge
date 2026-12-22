// The light viewer's page code. Models come from <script type="text/plain" id="m-<model>-<level>"> blocks: gzipped GLBs in base64.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { makePlayer } from 'rf-blend';

const $ = (id) => document.getElementById(id), LIST = JSON.parse($('models-json').textContent), CROSS = 0.35, TURN = 0.75;
const canvas = $('view'), renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(2, devicePixelRatio || 1)); renderer.toneMapping = THREE.NeutralToneMapping; renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(32, 1, 0.01, 2000), orbit = new OrbitControls(camera, canvas);
orbit.enableDamping = true; orbit.maxPolarAngle = Math.PI * 0.53;
const pm = new THREE.PMREMGenerator(renderer); scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture; scene.environmentIntensity = 0.55;
scene.add(new THREE.HemisphereLight('#f4f1ea', '#4a4a40', 1.1));
const sun = new THREE.DirectionalLight('#fff1dd', 2.7); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.02; scene.add(sun, sun.target);
const rim = new THREE.DirectionalLight('#bcd2ff', 1); scene.add(rim, rim.target);
// the floor is only a shadow and a grid that fades out, so the backdrop (the page's own gradient) has no horizon
const floor = new THREE.Mesh(new THREE.CircleGeometry(1, 48).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({ opacity: 0.34, color: '#0b1614' })); floor.receiveShadow = true; scene.add(floor);
const grid = (() => {
  const N = 40, R = 5, at = [], col = [], step = R / N * 2; // cells of 0.25 out to 5, faded by distance
  const add = (x, z) => { at.push(x, 0, z); col.push(1, 1, 1, 0.24 * Math.max(0, 1 - Math.hypot(x, z) / R) ** 1.5); };
  for (let i = 0; i <= N; i++) for (let k = 0; k < N; k++) { const a = -R + i * step, b = -R + k * step; add(a, b); add(a, b + step); add(b, a); add(b + step, a); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
  const l = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, toneMapped: false })); scene.add(l); return l;
})();

const S = { model: null, levels: [], lod: 0, compare: false, auto: false, wire: false, recipe: null, t: 0, from: null, playing: true, rate: 1, gear: 0.5, size: 1, box: new THREE.Box3() };
const say = (t) => { $('msg').hidden = !t; $('msg').textContent = t || ''; };
const loader = new GLTFLoader(), cache = new Map();

async function bytesOf(id, n) {
  const bin = atob($(`m-${id}-${n}`).textContent.trim()), a = new Uint8Array(bin.length); for (let i = 0; i < a.length; i++) a[i] = bin.charCodeAt(i);
  return new Response(new Blob([a]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}
async function levelFrom(buf, once = []) {
  const g = await loader.parseAsync(buf, ''), root = g.scene; let tris = 0; const mats = new Set();
  root.traverse((o) => { if (!o.isMesh) return; o.castShadow = o.receiveShadow = true; o.frustumCulled = false; tris += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3; for (const m of [o.material].flat()) mats.add(m); });
  for (const c of g.animations) c.userData = { once: once.includes(c.name) };
  const holder = new THREE.Group(); holder.add(root);
  return { holder, root, clips: g.animations, tris: Math.round(tris), mats, buf, player: makePlayer(root, g.animations) };
}
async function loadModel(m) {
  if (!cache.has(m.id)) cache.set(m.id, (async () => { const out = []; for (let n = 0; n < m.levels; n++) out.push(await levelFrom(await bytesOf(m.id, n), m.once)); return out; })());
  return cache.get(m.id);
}

const button = (text, on, extra = {}) => Object.assign(document.createElement('button'), { textContent: text, onclick: on, ...extra });
function press(box, el) { for (const b of box.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b === el)); }

async function show(m, levels = null) {
  say(`Opening ${m.title}`);
  let L; try { L = levels || await loadModel(m); } catch (e) { say(`${m.title} did not open: ${e.message}`); return; }
  for (const l of S.levels) scene.remove(l.holder);
  Object.assign(S, { model: m, levels: L, lod: 0, from: null, recipe: null, t: 0 });
  for (const l of L) scene.add(l.holder);
  for (const b of $('models').querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.id === m.id));
  $('levels').replaceChildren(...L.map((l, i) => { const b = button('', () => setLod(i)); b.append(Object.assign(document.createElement('span'), { textContent: i ? `LOD ${i}` : 'Full' }), Object.assign(document.createElement('span'), { textContent: `${l.tris.toLocaleString('en-US')} tris` })); return b; }));
  $('compare').disabled = $('auto').disabled = L.length < 2; if (L.length < 2) S.compare = S.auto = false;
  const blends = m.blends || [], solo = L[0].clips.map((c) => ({ name: c.name, base: c.name, once: c.userData.once, solo: true }));
  $('blendbox').hidden = !blends.length;
  $('blends').replaceChildren(...blends.map((r) => button(r.name, () => play(r)))); $('clips').replaceChildren(...solo.map((r) => button(r.name.replace(/_/g, ' '), () => play(r))));
  S.recipes = [...blends, ...solo];
  frame(); if (S.recipes.length) play(S.recipes[0]); else $('now').textContent = 'This file has no animation';
  layout(); say('');
}
function play(r) {
  if (r === S.recipe) { S.t = 0; return; }
  try { S.from = S.recipe ? { recipe: S.recipe, t: S.t, w: 1 } : null; for (const l of S.levels) l.player.play(r); } catch (e) { say(e.message); return; }
  S.recipe = r; S.t = 0;
  const i = S.recipes.indexOf(r), nb = $('blends').children.length; press($('blends'), $('blends').children[i]); press($('clips'), $('clips').children[i - nb]);
  const sp = r.base.speed; $('gait').hidden = !sp; if (sp) $('fast').textContent = sp.at(-1)[0].toUpperCase() + sp.at(-1).slice(1);
  $('now').textContent = r.solo ? `One clip: ${r.name.replace(/_/g, ' ')}` : describe(r);
}
function describe(r) {
  const b = r.base, base = typeof b === 'string' ? b : b.speed ? b.speed.join(' to ') + ', feet in step' : b.steps.map((s) => s[0]).join(', then ');
  return [base, ...(r.over || []).map((o) => `${o.clip.replace(/_/g, ' ')} on top`)].join(' + ');
}

// ---------- levels of detail ----------
function setLod(n) { S.lod = n; S.auto = S.compare = false; layout(); }
function layout() {
  const L = S.levels, gap = S.span * 1.08;
  L.forEach((l, i) => { l.holder.visible = S.compare || i === S.lod; l.holder.position.x = S.compare ? (i - (L.length - 1) / 2) * gap : 0; l.holder.rotation.y = S.compare ? -TURN : 0; for (const m of l.mats) m.wireframe = S.wire; });
  press($('levels'), S.compare ? null : $('levels').children[S.lod]);
  for (const [id, on] of [['compare', S.compare], ['auto', S.auto], ['wire', S.wire]]) $(id).setAttribute('aria-pressed', String(on));
  $('tags').replaceChildren(...(S.compare ? L.map((l, i) => { const d = document.createElement('div'); d.innerHTML = `<b></b><span></span>`; d.firstChild.textContent = i ? `LOD ${i}` : 'Full'; d.lastChild.textContent = `${l.tris.toLocaleString('en-US')} tris`; return d; }) : []));
  $('note').textContent = L.length < 2 ? 'This file has one level.' : S.compare ? 'The same moment at every level.' : S.auto ? 'Scroll out: the model gets simpler as it gets smaller, as in a game.' : 'Simpler copies a game shows when the model is far away.';
}
const seen = () => S.size / (2 * camera.position.distanceTo(S.mid) * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))); // share of the picture height
function autoLod() { const s = seen(), n = Math.min(S.levels.length - 1, s > 0.42 ? 0 : s > 0.2 ? 1 : s > 0.09 ? 2 : 3); if (n !== S.lod) { S.lod = n; layout(); } }

// ---------- camera ----------
function frame() {
  // the space the model needs in every clip, so nothing leaves the picture
  for (const l of S.levels) { l.holder.position.set(0, 0, 0); l.holder.rotation.y = 0; }
  const box = new THREE.Box3(), L = S.levels[0], rs = L.clips.filter((c) => !/^(spawn|construct|death|explode)$/.test(c.name)).map((c) => ({ base: c.name })); /* flying pieces may leave the picture */ box.setFromObject(L.root, true); S.rest = box.clone();
  if (rs.length) { for (const r of rs) { L.player.play(r); for (const f of [0.2, 0.55, 0.85]) { L.player.pose(L.player.duration(r) * f); L.root.updateMatrixWorld(true); box.union(new THREE.Box3().setFromObject(L.root, true)); } } }
  const far = S.rest.getSize(new THREE.Vector3()), more = Math.max(far.x, far.y, far.z) * 0.3; box.intersect(S.rest.clone().expandByScalar(more)); // a shell or a puff of smoke may fly out of the picture
  S.box = box; const s = box.getSize(new THREE.Vector3()), r = Math.max(s.x, s.y, s.z); S.mid = box.getCenter(new THREE.Vector3()); S.size = s.y; S.r = r;
  const q = S.rest.getSize(new THREE.Vector3()); S.span = q.x * Math.cos(TURN) + q.z * Math.sin(TURN); // how wide a turned copy is
  floor.scale.setScalar(r * 12); grid.scale.setScalar(r);
  sun.position.set(r * 1.2, r * 3, r * 1.5).add(S.mid); sun.target.position.copy(S.mid); rim.position.set(-r * 2, r * 1.4, -r * 2).add(S.mid); rim.target.position.copy(S.mid);
  aim();
}
function aim() {
  // side by side: a long lens, so every copy is seen from the same side
  camera.fov = S.compare ? 9 : 32; resize();
  const n = S.compare ? S.levels.length : 1, r = S.r, w = canvas.clientWidth || 1, h = canvas.clientHeight || 1, asp = (w - pad.x) / (h - pad.y), half = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * (h - pad.y) / h;
  const size = S.box.getSize(new THREE.Vector3()), wide = n > 1 ? S.span * 1.08 * n : Math.hypot(size.x, size.z) * 0.82, d = Math.max(size.y / 2 / half, wide / 2 / half / asp) * 1.12 + (n > 1 ? 0 : size.z * 0.35);
  const dir = n > 1 ? new THREE.Vector3(0, 0.14, 1) : new THREE.Vector3(0.75, 0.32, 1); camera.position.copy(S.mid).addScaledVector(dir.normalize(), d); orbit.target.copy(S.mid);
  camera.near = r / 200; camera.far = r * 120; camera.updateProjectionMatrix(); orbit.minDistance = r * 0.3; orbit.maxDistance = Math.max(d * 1.5, r * 16); orbit.update();
  const c = sun.shadow.camera, k = Math.max(r, wide) * 0.75; c.left = c.bottom = -k; c.right = c.top = k; c.near = r * 0.1; c.far = r * 8 + k; c.updateProjectionMatrix();
}
const pad = { x: 0, y: 0 }; // the panel's share of the picture: the model is centred in the rest
function resize() { const w = canvas.clientWidth, h = canvas.clientHeight; if (!w || !h) return; const p = renderer.getPixelRatio(), side = w > 760; pad.x = side ? $('lod').offsetWidth + 14 : 0; pad.y = side ? 0 : $('lod').offsetHeight + 8; const key = [w, h, pad.x, pad.y, camera.fov].join(); if (key !== S.view) { S.view = key; camera.aspect = w / h; camera.setViewOffset(w, h, pad.x / 2, -pad.y / 2, w, h); }
  if (canvas.width !== Math.floor(w * p) || canvas.height !== Math.floor(h * p)) renderer.setSize(w, h, false);
}

function step(dt) {
  if (!S.levels.length) return;
  if (S.playing) { S.t += dt * S.rate; if (S.from) { S.from.t += dt * S.rate; S.from.w -= dt / CROSS; if (S.from.w <= 0) S.from = null; } }
  if (S.auto) autoLod();
  if (S.recipe) for (const [i, l] of S.levels.entries()) if (S.compare || i === S.lod) l.player.pose(S.t, S.gear, S.from);
}
const v = new THREE.Vector3();
function draw() {
  resize(); orbit.update(); renderer.render(scene, camera);
  if (S.compare) [...$('tags').children].forEach((d, i) => { v.set(S.levels[i].holder.position.x + S.mid.x, S.box.min.y, S.rest.max.z).project(camera); d.style.left = `${(v.x + 1) / 2 * canvas.clientWidth}px`; d.style.top = `${Math.min(canvas.clientHeight - 38, (1 - v.y) / 2 * canvas.clientHeight + 8)}px`; });
}
let last = performance.now(); renderer.setAnimationLoop((now) => { step(Math.min(0.1, (now - last) / 1000)); last = now; draw(); });

// ---------- controls ----------
for (const g of new Set(LIST.map((m) => m.group))) { const box = document.createElement('div'); box.setAttribute('role', 'group'); box.setAttribute('aria-label', g); box.append(Object.assign(document.createElement('span'), { textContent: g }), ...LIST.filter((m) => m.group === g).map((m) => { const b = button(m.title, () => show(m)); b.dataset.id = m.id; return b; })); $('models').append(box); }
$('compare').onclick = () => { S.compare = !S.compare; S.auto = false; layout(); aim(); };
$('auto').onclick = () => { const was = S.compare; S.auto = !S.auto; S.compare = false; layout(); if (was) aim(); };
$('wire').onclick = () => { S.wire = !S.wire; layout(); };
$('pause').onclick = () => { S.playing = !S.playing; $('pause').textContent = S.playing ? 'Pause' : 'Play'; };
$('rate').oninput = (e) => { S.rate = +e.target.value; $('ratev').textContent = `${S.rate.toFixed(1)}x`; };
$('gear').oninput = (e) => { S.gear = +e.target.value; };
$('save').onclick = () => { const l = S.levels[S.lod]; if (!l) return; const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([l.buf], { type: 'model/gltf-binary' })); a.download = `${S.model.id}${S.lod ? `_LOD${S.lod}` : ''}.glb`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); };
addEventListener('keydown', (e) => { if (e.key === ' ' && !/BUTTON|INPUT/.test(e.target.tagName)) { e.preventDefault(); $('pause').click(); } });
$('open').onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('file').click(); } };
async function openFile(f) {
  if (!f) return; if (!/\.glb$/i.test(f.name)) { say('Only .glb files open here.'); setTimeout(say, 2500); return; }
  say(`Opening ${f.name}`);
  try { const l = await levelFrom(await f.arrayBuffer()), has = (n) => l.clips.some((c) => c.name === n), gait = ['idle', 'walk', has('run') ? 'run' : 'trot'];
    await show({ id: f.name.replace(/\.glb$/i, ''), title: f.name, blends: gait.every(has) ? [{ name: `Stand to ${gait[2]}`, base: { speed: gait } }] : [] }, [l]);
  } catch (e) { say(`${f.name} did not open: ${e.message}`); }
}
$('file').onchange = (e) => { openFile(e.target.files[0]); e.target.value = ''; };
addEventListener('dragover', (e) => e.preventDefault()); addEventListener('drop', (e) => { e.preventDefault(); openFile(e.dataTransfer.files[0]); });

// for tests (tools/viewer-test.mjs) and the curious
window.rfv = { S, LIST, show, play, setLod, aim, layout, step, draw, THREE, camera, orbit, recipe: (name) => S.recipes.find((r) => r.name === name) };
const Q = new URLSearchParams(location.search), first = LIST.find((m) => m.id === Q.get('model')) || LIST[0];
show(first).then(() => { window.rfv.ready = true; });
