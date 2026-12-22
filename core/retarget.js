// Retargeting: put animation from another skeleton onto a rig-forge skeleton.
// Sources: .glb/.gltf, .fbx (Mixamo exports), .bvh (mocap), or another rig-forge doc (exact: its own solved frames,
// springs and IK included). Bone names are matched by meaning, not spelling (Mixamo, VRM/VRoid, Unreal, Blender/
// Rigify, 3ds Max Biped, Character Creator, rig-forge...), with an explicit map to override.
//
// Pose matching in world space: each mapped target bone is turned so it POINTS where its source bone points, frame by
// frame. Rest-pose differences (T-pose source onto an A-pose target), proportions and units drop out; skipped
// intermediate bones (Mixamo's 3 spine bones onto rig-forge's 2) don't matter because world orientations are matched.
//   target world rotation = D(t) * C   with D(t) = source world(t) * inverse(source rest)   (the source bone's motion)
//   and C = shortest rotation taking the target bone's rest direction onto the source bone's rest direction.
// Hips translation is scaled by the ratio of hip heights; the source's facing is detected (from its hips) and turned
// to +Z. The result is an ordinary add_clip op with quaternion keys, so it bakes, checks and exports like any clip.
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { quatMul, quatInv, quatRotate, slerp, sub, norm, cross, dot, len } from './math.js';
import { clipFrames } from './springs.js';
import { resolveBones } from './build.js';

const r5 = (x) => Math.round(x * 1e5) / 1e5;
function fromTo(a, b) {
  const d = dot(a, b);
  if (d < -0.999999) { const ax = norm(Math.abs(a[0]) < 0.9 ? cross(a, [1, 0, 0]) : cross(a, [0, 1, 0])); return [ax[0], ax[1], ax[2], 0]; }
  const c = cross(a, b), q = [c[0], c[1], c[2], 1 + d], l = Math.hypot(...q);
  return q.map((x) => x / l);
}
const qAngle = (a, b) => 2 * Math.acos(Math.min(1, Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]))) * 57.29578;

// ---------------------------------------------------------------- bone names -> meaning
const NOISE = new Set(['mixamorig', 'def', 'bip01', 'bip001', 'bip', 'j', 'cc', 'base', 'armature', 'b', 'jnt', 'bn', 'bone', 'c', 'rig', 'skeleton', 'sk', 'char', 'character']);
export function tokens(s) {
  return String(s).replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .split(/[\s_.:|\-]+/).filter(Boolean).map((t) => t.toLowerCase());
}
const FINGER = { thumb: 'thumb', index: 'index', middle: 'middle', ring: 'ring', pinky: 'little', little: 'little' };
// A four-legged source's legs, by words: front / fore vs hind / back / rear, and which segment (upper, lower, paw, toe;
// or a number 1..4 along the leg) -> the slots rig-forge's quadruped uses (front legs are its arm bones).
function legOf(key) {
  const fr = /front|fore/.test(key), hi = /hind|back|rear/.test(key);
  if (fr === hi || !/leg|limb|paw|hoof|foot|thigh|shin|calf|knee|hock|ankle|wrist|toe|digit|upper|lower|humerus|femur|cannon|pastern/.test(key)) return null;
  const n = /(\d)\D*$/.exec(key)?.[1];
  const seg = /toe|digit/.test(key) || n === '4' ? 3 : /paw|hoof|foot|wrist|ankle|pastern/.test(key) || n === '3' ? 2
    : /lower|shin|calf|knee|hock|cannon|elbow|forearm/.test(key) || n === '2' ? 1 : 0;
  const slots = fr ? ['upperArm', 'lowerArm', 'hand', null] : ['upperLeg', 'lowerLeg', 'foot', 'toes'];
  return slots[seg] ? { slot: slots[seg] } : null;
}
// Bone roles per template: which names (tokens joined, side and noise words dropped) mean each rig-forge slot, for
// import_clips. Every table is tried in this order (a source file rarely says what animal it is), so a quadruped,
// bird, fish, snake, bug or octopus source maps onto the matching template. A row with a chain maps a run of bones
// first-to-first and last-to-last per side (a 3-bone source neck onto a 2-bone one). The humanoid rows also name
// the quadruped's spine, neck, head, jaw, tail and paws (hand = front paw, foot = hind paw).
export const ROLE_TABLE = {
  humanoid: [
    ['hips', /^(hips?|pelvis)$/], ['spine', /^(spine\d*|abdomen|torso|chest|upperchest|waist)$/, 'spine'], ['neck', /^neck\d*$/, 'neck'],
    ['head', /^head$/], ['jaw', /^jaw$/], ['shoulder', /^(shoulder|clavicle|collar(bone)?)$/],
    ['upperArm', /^(upperarm|arm|uparm|humerus)$/], ['lowerArm', /^(forearm|lowerarm|elbow)$/], ['hand', /^(hand|wrist)$/],
    ['upperLeg', /^(upleg|upperleg|thigh|uleg)$/], ['lowerLeg', /^(leg|lowerleg|calf|shin|knee)$/], ['foot', /^(foot|ankle)$/],
    ['toes', /^(toebase|toes?\d*|ball)$/], ['tail', /^tail\d*$/, 'tail'],
  ],
  quadruped: [['(legs)', legOf], ['hips', /^(body|thorax|cephalothorax)$/]],
  bird: [['wing', /^((upper|fore|lower|hand|tip|outer|inner|mid)?wing\d*|wing(upper|fore|lower|hand|tip|outer|inner|mid)\d*)$/, 'wing'], ['foot', /^(tarsus|tarsometatarsus|metatarsus)$/]],
  fish: [['tailfin', /^(tailfin|caudal(fin)?|fin(tail|caudal))$/], ['finPectoral', /^(pectoral(fin)?|finpectoral|sidefin)$/], ['finDorsal', /^(dorsal(fin)?|findorsal)$/]],
  serpent: [['spine', /^(body\d+|segment\d*|vertebra\d*)$/, 'spine']],
  // numbered limbs: leg<i>_<k> (arthropod), arm<i>_<k> (tentacled; tentacle<i> too), feeder<i>_<k>: one chain per limb
  arthropod: [['(limbs)', (key, rest) => { const m = /^(leg|arm|tentacle|feeder)_?(\d+)(?:_(\d+))?$/.exec(rest.join('_')); return m ? { slot: 'limb', chain: `${m[1] === 'tentacle' ? 'arm' : m[1]}${m[2]}` } : null; }],
    ['antenna', /^antenna\d*$/, 'antenna'], ['eyestalk', /^eyestalk\d*$/, 'eyestalk'], ['claw', /^claw\d*$/, 'claw'], ['mandible', /^mandible\d*$/, 'mandible'], ['pincer', /^pincer$/]],
  tentacled: [['hips', /^mantle$/]],
};
const ROLE_ROWS = Object.values(ROLE_TABLE).flat();
// -> { slot, side, chain?, n? } or null. slot names follow rig-forge's templates (upperArm, lowerLeg, wing, tailfin...).
export function canon(name) {
  const tk = tokens(name);
  if (tk.some((t) => t === 'end' || t === 'nub' || t === 'tip' || t === 'top' || t === 'ik' || t === 'pole' || t === 'mch' || t === 'org' || t === 'twist' || t === 'roll')) return null;
  let side = '';
  const rest = [];
  for (const t of tk) {
    if (t === 'left' || t === 'l') side = 'L';
    else if (t === 'right' || t === 'r') side = 'R';
    else if (!NOISE.has(t)) rest.push(t);
  }
  const key = rest.join('');
  const f = /^(?:hand)?(thumb|index|middle|ring|pinky|little)(?:0*(\d+)|(metacarpal|proximal|intermediate|distal))?$/.exec(key);
  if (f) {
    const n = f[2] ? +f[2] : { metacarpal: 0, proximal: 1, intermediate: 2, distal: 3 }[f[3]] ?? 1;
    return n >= 1 && n <= 3 ? { slot: `${FINGER[f[1]]}${n}`, side } : null;
  }
  for (const [slot, re, chain] of ROLE_ROWS) {
    if (typeof re === 'function') { const r = re(key, rest); if (r) return { ...r, side }; continue; }
    if (re.test(key)) return { slot, side, ...(chain ? { chain } : {}) };
  }
  return null;
}
const slotKey = (c) => `${c.slot}${c.side ? '.' + c.side : ''}`;

// Map source bone names onto target bones. Chains (spine, neck, tail) map first-to-first and last-to-last.
export function mapBones(src, tgt, override = {}) {
  const depthOf = (list) => { const m = new Map(list.map((b) => [b.name, b])), d = new Map(); const D = (n) => { if (d.has(n)) return d.get(n); const b = m.get(n); const v = b && b.parent && m.has(b.parent) ? D(b.parent) + 1 : 0; d.set(n, v); return v; }; list.forEach((b) => D(b.name)); return d; };
  const group = (list) => {
    const dep = depthOf(list), g = new Map();
    for (const b of list) { const c = canon(b.name); if (!c) continue; const k = c.chain ? `#${c.chain}${c.side ? '.' + c.side : ''}` : slotKey(c); if (!g.has(k)) g.set(k, []); g.get(k).push(b.name); }
    for (const v of g.values()) v.sort((a, b) => dep.get(a) - dep.get(b));
    return g;
  };
  const gs = group(src), gt = group(tgt), pairs = new Map();
  for (const [k, tn] of gt) {
    const sn = gs.get(k);
    if (!sn) continue;
    if (k.startsWith('#')) tn.forEach((t, i) => pairs.set(t, sn[tn.length === 1 ? sn.length - 1 : Math.round((i * (sn.length - 1)) / (tn.length - 1))]));
    else pairs.set(tn[0], sn[0]);
  }
  // what no role matched: a source bone of the very same name (another rig-forge doc of the same template, a hand-built
  // rig with its own names)
  const srcNames = new Map(src.map((b) => [String(b.name).toLowerCase(), b.name]));
  for (const b of tgt) if (!pairs.has(b.name) && srcNames.has(String(b.name).toLowerCase())) pairs.set(b.name, srcNames.get(String(b.name).toLowerCase()));
  for (const [s, t] of Object.entries(override || {})) {
    if (!tgt.some((b) => b.name === t)) throw new Error(`map: target bone '${t}' doesn't exist`);
    if (!src.some((b) => b.name === s)) throw new Error(`map: source bone '${s}' doesn't exist (source bones: ${src.slice(0, 30).map((b) => b.name).join(', ')}...)`);
    pairs.set(t, s);
  }
  return pairs; // target name -> source name
}

// ---------------------------------------------------------------- sources
// A source: { kind, bones: [{name, parent}], rest: Map name -> {q, p} (world), clips: [{name, duration, loop}],
//             sample(clipName, fps) -> { times, worlds: [Map name -> {q, p}] } }
let loadersReady = null;
async function threeLoaders() {
  loadersReady ||= (async () => {
    // No DOM in Node: textures are irrelevant to motion, so image loads become empty textures.
    // GLTFLoader turns an embedded image into a blob URL through self.URL (a browser global): give it Node's URL
    if (typeof self === 'undefined') globalThis.self = { URL };
    THREE.TextureLoader.prototype.load = function (url, onLoad) { const t = new THREE.Texture(); if (onLoad) setTimeout(() => onLoad(t), 0); return t; };
    const [{ GLTFLoader }, { FBXLoader }, { BVHLoader }] = await Promise.all([import('three/addons/loaders/GLTFLoader.js'), import('three/addons/loaders/FBXLoader.js'), import('three/addons/loaders/BVHLoader.js')]);
    return { GLTFLoader, FBXLoader, BVHLoader };
  })();
  return loadersReady;
}
async function threeSource(file) {
  const ext = path.extname(file).toLowerCase(), buf = fs.readFileSync(file);
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  const { GLTFLoader, FBXLoader, BVHLoader } = await threeLoaders();
  let root, clips;
  if (ext === '.glb' || ext === '.gltf' || ext === '.vrma' || ext === '.vrm') {
    const g = await new GLTFLoader().parseAsync(ext === '.gltf' ? buf.toString('utf8') : ab, path.dirname(file) + path.sep);
    root = g.scene; clips = g.animations;
  } else if (ext === '.fbx') {
    root = new FBXLoader().parse(ab, path.dirname(file) + path.sep); clips = root.animations;
  } else if (ext === '.bvh') {
    const r = new BVHLoader().parse(buf.toString('utf8'));
    root = new THREE.Group(); root.add(r.skeleton.bones[0]); clips = [r.clip];
  } else throw new Error(`can't read '${ext}' animation files: use .glb, .gltf, .fbx or .bvh (or a rig-forge doc name)`);
  return sourceFromObject(root, clips, { kind: ext.slice(1), file });
}
// A source from any three.js scene + AnimationClips (also used by tests to drive a real rig with known motion).
export function sourceFromObject(root, clips, meta = {}) {
  const nodes = [];
  root.traverse((o) => { if (o !== root) nodes.push(o); });
  const isBone = nodes.some((o) => o.isBone) ? (o) => o.isBone : () => true;
  const bones = nodes.filter(isBone).filter((o) => o.name);
  const names = new Set(bones.map((b) => b.name));
  const parentOf = (o) => { let p = o.parent; while (p && p !== root && !names.has(p.name)) p = p.parent; return p && p !== root ? p.name : null; };
  const restTRS = nodes.map((o) => [o, o.position.clone(), o.quaternion.clone(), o.scale.clone()]);
  const restore = () => { for (const [o, p, q, s] of restTRS) { o.position.copy(p); o.quaternion.copy(q); o.scale.copy(s); } };
  const read = () => {
    root.updateMatrixWorld(true);
    const W = new Map(), p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
    for (const b of bones) { b.matrixWorld.decompose(p, q, s); W.set(b.name, { q: [q.x, q.y, q.z, q.w], p: [p.x, p.y, p.z] }); }
    return W;
  };
  restore();
  const rest = read();
  const mixer = new THREE.AnimationMixer(root);
  return {
    kind: meta.kind || 'three', file: meta.file || '(in memory)',
    bones: bones.map((b) => ({ name: b.name, parent: parentOf(b) })), rest,
    clips: clips.map((c) => ({ name: c.name || 'clip', duration: c.duration, loop: true })),
    sample(name, fps) {
      const clip = clips.find((c) => (c.name || 'clip') === name);
      restore(); mixer.stopAllAction();
      const act = mixer.clipAction(clip); act.reset(); act.play();
      const n = Math.max(2, Math.round(clip.duration * fps) + 1), times = [], worlds = [];
      for (let f = 0; f < n; f++) { const t = (f / (n - 1)) * clip.duration; mixer.setTime(Math.min(t, clip.duration - 1e-6)); times.push(t); worlds.push(read()); }
      act.stop(); restore();
      return { times, worlds };
    },
  };
}
// Another rig-forge doc: its own solved frames (IK, springs, procedural clips) at bind = identity rotations.
function docSource(fg) {
  const { bones } = resolveBones(fg.state);
  return {
    kind: 'rig-forge', doc: fg.name,
    bones: bones.map((b) => ({ name: b.name, parent: b.parent })),
    rest: new Map(bones.map((b) => [b.name, { q: [0, 0, 0, 1], p: [...b.head] }])),
    clips: fg.state.clips.map((c) => ({ name: c.name, duration: clipFrames(bones, c, { settings: fg.state.settings }).times.at(-1), loop: c.loop !== false })),
    sample(name, fps) { const c = fg.state.clips.find((x) => x.name === name); const r = clipFrames(bones, c, { fps, settings: fg.state.settings }); return { times: [...r.times], worlds: r.worlds }; },
  };
}
export async function loadSource(from, { openDoc } = {}) {
  if (from && typeof from === 'object' && from.state) return docSource(from);
  const s = String(from);
  if (/\.(glb|gltf|fbx|bvh|vrma|vrm)$/i.test(s)) {
    const f = [s, path.resolve(s)].find((x) => fs.existsSync(x));
    if (!f) throw new Error(`no file '${s}'`);
    return threeSource(f);
  }
  const ext = /\.(\w{2,5})$/.exec(s);
  if (ext && !openDoc) throw new Error(`can't read '.${ext[1]}' animation files: use .glb, .gltf, .fbx or .bvh (or a rig-forge doc name)`);
  if (!openDoc) throw new Error(`'${s}' is not a .glb/.gltf/.fbx/.bvh file`);
  return docSource(openDoc(s.replace(/^doc:/, '')));
}

// ---------------------------------------------------------------- the retarget
// -> { op: add_clip, report }
export function retargetClip(src, clipName, target, opts = {}) {
  const { bones: tb, state } = target;
  const fps = opts.fps || 30;
  const pairs = opts.pairs || mapBones(src.bones, tb, opts.map);
  if (!pairs.size) throw new Error(`no bones matched between the source (${src.bones.slice(0, 12).map((b) => b.name).join(', ')}...) and this skeleton; pass map {sourceBone: targetBone}`);
  const tIdx = new Map(tb.map((b, i) => [b.name, i])), byT = new Map(tb.map((b) => [b.name, b]));
  const srcOf = (t) => pairs.get(t);
  // the source's facing: its left-to-right hip (or shoulder) line, turned so it faces +Z like rig-forge
  const srcAt = (slot, side) => [...pairs].find(([t]) => { const c = canon(t); return c?.slot === slot && c.side === side; })?.[1];
  let lft = srcAt('upperLeg', 'L') || srcAt('upperArm', 'L') || srcAt('shoulder', 'L'), rgt = srcAt('upperLeg', 'R') || srcAt('upperArm', 'R') || srcAt('shoulder', 'R');
  if (!lft || !rgt) { // no hips or shoulders (a bug, an octopus, a fish): the first mapped .L / .R pair of the target
    const tw = tb.find((t) => /\.L$/.test(t.name) && pairs.has(t.name) && pairs.has(t.name.replace(/\.L$/, '.R')));
    if (tw) { lft = pairs.get(tw.name); rgt = pairs.get(tw.name.replace(/\.L$/, '.R')); }
  }
  let Qf = [0, 0, 0, 1];
  const a = src.rest.get(lft), b2 = src.rest.get(rgt);
  if (a && b2) {
    const ltr = sub(b2.p, a.p), fwd = norm([ltr[2], 0, -ltr[0]]); // cross(up, leftToRight)
    let ang = Math.atan2(fwd[0], fwd[2]);
    const snap = Math.round(ang / (Math.PI / 2)) * (Math.PI / 2);
    if (Math.abs(ang - snap) < (4 * Math.PI) / 180) ang = snap; // slightly asymmetric hips: keep a clean cardinal facing
    Qf = [0, Math.sin(-ang / 2), 0, Math.cos(-ang / 2)];
  }
  const face = (q) => quatMul(Qf, q), faceP = (p) => quatRotate(Qf, p);
  // rest alignment per mapped target bone
  const C = new Map();
  for (const t of tb) {
    const s = srcOf(t.name);
    if (!s) continue;
    const kid = tb.find((k) => k.parent === t.name && srcOf(k.name));
    if (!kid) continue;
    const dt = sub(kid.head, t.head), ds = faceP(sub(src.rest.get(srcOf(kid.name)).p, src.rest.get(s).p));
    if (len(dt) < 1e-6 || len(ds) < 1e-9) continue;
    C.set(t.name, fromTo(norm(dt), norm(ds)));
  }
  const alignOf = (name) => { let n = name; while (n) { if (C.has(n)) return C.get(n); n = byT.get(n)?.parent; } return [0, 0, 0, 1]; };
  // hip height ratio (units + proportions)
  const tHips = tb.find((t) => canon(t.name)?.slot === 'hips') || tb.find((t) => !t.parent);
  const sHips = tHips && srcOf(tHips.name);
  const tMinY = Math.min(...tb.map((t) => Math.min(t.head[1], t.tail[1]))), sMinY = Math.min(...[...src.rest.values()].map((r) => faceP(r.p)[1]));
  const k = sHips ? (tHips.head[1] - tMinY) / Math.max(1e-6, faceP(src.rest.get(sHips).p)[1] - sMinY) : 1;
  // frames
  const { times, worlds } = src.sample(clipName, fps);
  const duration = times.at(-1);
  const restInv = new Map([...pairs.values()].map((s) => [s, quatInv(face(src.rest.get(s).q))]));
  const local = tb.map(() => []), rootKeys = [];
  for (let f = 0; f < times.length; f++) {
    const W = worlds[f], WT = new Map();
    for (const t of tb) { // parents first (resolveBones order)
      const s = srcOf(t.name), P = t.parent ? WT.get(t.parent) : [0, 0, 0, 1];
      let w;
      if (s && W.get(s)) w = quatMul(quatMul(face(W.get(s).q), restInv.get(s)), C.get(t.name) || alignOf(t.parent || t.name));
      else w = P || [0, 0, 0, 1]; // unmapped: keep its rest relative to the parent
      WT.set(t.name, w);
      const l = t.parent ? quatMul(quatInv(P), w) : w, prev = local[tIdx.get(t.name)].at(-1);
      const lq = prev && prev[1][0] * l[0] + prev[1][1] * l[1] + prev[1][2] * l[2] + prev[1][3] * l[3] < 0 ? l.map((x) => -x) : l;
      local[tIdx.get(t.name)].push([times[f], lq]);
    }
    if (sHips && W.get(sHips)) { const d = faceP(sub(W.get(sHips).p, src.rest.get(sHips).p)).map((x) => x * k); rootKeys.push([times[f], opts.inPlace ? [0, d[1], 0] : d]); }
  }
  // key reduction: drop keys that slerping their kept neighbours reproduces within 0.25 degrees
  const reduce = (keys, tol = 0.25) => {
    if (keys.length <= 2) return keys;
    const out = [keys[0]];
    for (let i = 1; i < keys.length - 1; i++) {
      const p = out.at(-1), nx = keys[i + 1], u = (keys[i][0] - p[0]) / (nx[0] - p[0]);
      if (qAngle(slerp(p[1], nx[1], u), keys[i][1]) > tol) out.push(keys[i]);
    }
    out.push(keys.at(-1));
    return out;
  };
  const quats = {};
  let nKeys = 0;
  tb.forEach((t, i) => {
    const ks = local[i];
    if (!ks.length || ks.every(([, q]) => qAngle(q, [0, 0, 0, 1]) < 0.05)) return; // never moves
    quats[t.name] = reduce(ks).map(([tt, q]) => [r5(tt), q.map(r5)]);
    nKeys += quats[t.name].length;
  });
  const moved = rootKeys.some(([, d]) => Math.hypot(...d) > 1e-4);
  const root = moved ? rootKeys.map(([tt, d]) => [r5(tt), d.map(r5)]) : null;
  const hasIK = state.bones.some((b) => b.ik || b.aim);
  const op = { op: 'add_clip', name: opts.as || clipName, duration: r5(duration), loop: opts.loop ?? true, keys: {}, quats, ...(root ? { root } : {}), ...(hasIK ? { ik: false } : {}) };
  const mappedT = [...pairs.keys()];
  return {
    op,
    report: {
      clip: op.name, from: clipName, duration: r5(duration), frames: times.length, keys: nKeys, bones: Object.keys(quats).length,
      scale: r5(k), facingTurnDeg: r5((2 * Math.atan2(Qf[1], Qf[3]) * 180) / Math.PI),
      ...(hasIK ? { note: 'clip is FK (ik:false): this skeleton has IK/aim constraints that would otherwise override the retargeted legs' } : {}),
      unmappedTarget: tb.filter((t) => !pairs.has(t.name) && !t.control).map((t) => t.name).slice(0, 30), mapped: mappedT.length,
      ...(times.length <= 3 ? { pose: 'only one or two frames: a single pose (often the bind / T-pose Mixamo ships as "mixamo.com"), not a motion' } : {}),
    },
  };
}
// Whole import: which clips, and the mapping report.
export async function importClips(target, from, opts = {}) {
  const src = await loadSource(from, opts);
  const { bones } = resolveBones(target.state);
  const tgt = { bones, state: target.state };
  const pairs = mapBones(src.bones, bones, opts.map);
  const want = opts.clips == null || opts.clips === '*' ? src.clips.map((c) => c.name) : [].concat(opts.clips);
  const missing = want.filter((n) => !src.clips.some((c) => c.name === n));
  if (missing.length) throw new Error(`no clip ${missing.map((m) => `'${m}'`).join(', ')} in the source. Clips: ${src.clips.map((c) => `${c.name} (${c.duration.toFixed(2)}s)`).join(', ') || '(none)'}`);
  const ops = [], reports = [];
  for (const name of want) {
    const sc = src.clips.find((c) => c.name === name);
    if (sc.duration < 1e-3) { reports.push({ clip: name, skipped: 'zero-length (a bind pose, not a motion)' }); continue; }
    const as = opts.as && want.length === 1 ? opts.as : `${opts.prefix || ''}${name.replace(/[^\w.-]+/g, '_')}`;
    const { op, report } = retargetClip(src, name, tgt, { ...opts, pairs, as, loop: opts.loop ?? sc.loop });
    ops.push(op); reports.push(report);
  }
  return {
    ops,
    report: {
      source: src.kind === 'rig-forge' ? `doc ${src.doc}` : `${src.kind} ${path.basename(src.file)}`, sourceBones: src.bones.length,
      mapping: Object.fromEntries([...pairs].map(([t, s]) => [t, s])), clips: reports,
    },
  };
}
