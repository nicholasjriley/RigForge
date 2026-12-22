// Does the exported GLB play back what rig-forge solved? Plays every clip of the GLB with three.js's own
// AnimationMixer (the runtime the viewer and most web games use) and compares each bone's world position and
// rotation with rig-forge's CPU pose (joint limits, IK, aim, pistons, slides) at many times.
//   node tools/glbcheck.mjs examples/robot_arm.rig.json        (or a models/ doc name)
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import * as THREE from 'three';
import { NodeIO } from '@gltf-transform/core';
import { Forge, openDoc } from '../core/forge.js';
import { clipSampler, worldPose } from '../core/anim.js';
import { resolveBones } from '../core/build.js';
import { clipFrames, hasSprings } from '../core/springs.js';
import { slerp } from '../core/math.js';

export async function glbCheck(fg, { samples = 25 } = {}) {
  const glb = await fg.glb();
  const gdoc = await new NodeIO().readBinary(glb);
  const root = gdoc.getRoot();
  const { bones } = resolveBones(fg.state);
  const out = [];
  for (const anim of root.listAnimations()) {
    // rebuild the node tree as three.js objects + the clip's tracks, exactly as GLTFLoader would
    const objs = new Map(), scene = new THREE.Object3D();
    for (const n of root.listNodes()) {
      const o = new THREE.Object3D(); o.name = n.getName();
      o.position.fromArray(n.getTranslation()); o.quaternion.fromArray(n.getRotation()); o.scale.fromArray(n.getScale()); // (a hidden effect bone rests at scale 0)
      objs.set(n, o);
    }
    for (const n of root.listNodes()) (n.getParentNode() ? objs.get(n.getParentNode()) : scene).add(objs.get(n));
    const tracks = anim.listChannels().filter((ch) => ch.getTargetNode()).map((ch) => { // (node-less: material pointer tracks, E-07)
      const s = ch.getSampler(), name = ch.getTargetNode().getName();
      const T = Array.from(s.getInput().getArray()), V = Array.from(s.getOutput().getArray());
      const path = ch.getTargetPath();
      const ip = s.getInterpolation() === 'STEP' ? THREE.InterpolateDiscrete : undefined; // (add_clip visible: STEP scale keys, as GLTFLoader plays them)
      return path === 'rotation' ? new THREE.QuaternionKeyframeTrack(`${name}.quaternion`, T, V, ip) : new THREE.VectorKeyframeTrack(`${name}.${path === 'scale' ? 'scale' : 'position'}`, T, V, ip);
    });
    const clip = new THREE.AnimationClip(anim.getName(), -1, tracks);
    const mixer = new THREE.AnimationMixer(scene);
    const action = mixer.clipAction(clip);
    const looping = anim.getExtras()?.loop !== false;
    // a one-shot clip must hold its last frame at t = duration (the default LoopRepeat wraps back to frame 0)
    if (anim.getExtras()?.loop === false) { action.setLoop(THREE.LoopOnce, 1); action.clampWhenFinished = true; }
    action.play();
    const c = fg.state.clips.find((x) => x.name === anim.getName());
    const { fn, duration } = clipSampler(c, bones);
    // ON the 30 fps keys the GLB must equal the solve (proves the bake); BETWEEN keys the difference is the
    // bake resolution (fast motion at 30 fps), reported separately. With spring bones the solve is the simulated
    // frames (stateful), and between keys the reference interpolates them.
    const fps = c.fps ?? fg.state.settings.fps ?? 30, nKeys = Math.max(2, Math.round(duration * fps) + 1); // the clip's own bake rate
    const sim = hasSprings(bones, fg.state.settings) ? clipFrames(bones, c, { fps, settings: fg.state.settings }) : null;
    const solved = (t) => {
      if (!sim) return worldPose(bones, fn(t));
      const x = (t / duration) * (nKeys - 1), f = Math.min(nKeys - 2, Math.floor(x)), u = x - f, A = sim.worlds[f], B2 = sim.worlds[f + 1];
      if (u < 1e-6) return A;
      return new Map(bones.map((b) => { const a = A.get(b.name), z = B2.get(b.name), sa = a.s || [1, 1, 1], sz = z.s || [1, 1, 1]; return [b.name, { q: slerp(a.q, z.q, u), p: a.p.map((v, k) => v + (z.p[k] - v) * u), s: sa.map((v, k) => v + (sz[k] - v) * u) }]; }));
    };
    const hasVis = bones.some((b) => b.vis);
    const measure = (times) => {
      action.reset().play(); // a one-shot clip that reached its end is paused: without this every later sample read frame 0
      let maxP = 0, maxDeg = 0, at = null;
      for (const t of times) {
        // a looping clip wraps to frame 0 AT t = duration in three.js; read its last key just before the wrap
        // (a STEP key at t is stored as float32 and can read a hair after t: a doc with vis bones reads 1 us later)
        mixer.setTime(looping && t >= duration - 1e-9 ? duration - 1e-6 : hasVis && t < duration - 1e-6 ? t + 1e-6 : t);
        scene.updateMatrixWorld(true);
        const W = solved(t);
        // (a vis bone's STEP scale holds the frame before: between keys compare it with that frame's solve)
        const Wh = hasVis ? solved((Math.floor((t / duration) * (nKeys - 1) + 1e-9) / (nKeys - 1)) * duration) : null;
        for (const b of bones) {
          const p = new THREE.Vector3(), q = new THREE.Quaternion(), sc = new THREE.Vector3();
          scene.getObjectByName(b.name).matrixWorld.decompose(p, q, sc);
          const w = W.get(b.name);
          const dp = Math.hypot(p.x - w.p[0], p.y - w.p[1], p.z - w.p[2]);
          // the angle of the relative turn, 2 atan2(|v|, |w|) of conj(solve) * glb with the solve normalised (acos of a
          // dot near 1 turned 1e-6 of rounding into 0.1 deg)
          const [ax, ay, az, aw] = w.q, nq = Math.hypot(ax, ay, az, aw) || 1, X = ax / nq, Y = ay / nq, Z = az / nq, Wq = aw / nq;
          const rw = Wq * q.w + X * q.x + Y * q.y + Z * q.z, rx = Wq * q.x - X * q.w - Y * q.z + Z * q.y, ry = Wq * q.y + X * q.z - Y * q.w - Z * q.x, rz = Wq * q.z - X * q.y + Y * q.x - Z * q.w;
          const deg = (2 * Math.atan2(Math.hypot(rx, ry, rz), Math.abs(rw)) * 180) / Math.PI;
          const ws = (b.vis && Wh ? Wh.get(b.name).s : w.s) || [1, 1, 1], ds = Math.max(Math.abs(sc.x - ws[0]), Math.abs(sc.y - ws[1]), Math.abs(sc.z - ws[2])) * 0.1; // scale error counted as 10 cm per unit
          if (dp > maxP || ds > maxP) { maxP = Math.max(dp, ds); at = { bone: b.name, t, ...(ds > dp ? { scale: true } : {}) }; }
          if (Math.min(Math.abs(sc.x), Math.abs(sc.y), Math.abs(sc.z)) > 1e-4) maxDeg = Math.max(maxDeg, deg); // a vanished (scale 0) bone has no rotation to read
        }
      }
      return { maxP, maxDeg, at };
    };
    const step = Math.max(1, Math.floor((nKeys - 1) / samples));
    const onKeys = [], between = [];
    for (let k = 0; k < nKeys; k += step) onKeys.push((k / (nKeys - 1)) * duration);
    for (let k = 0; k + 1 < nKeys; k += step) between.push(((k + 0.5) / (nKeys - 1)) * duration);
    const a = measure(onKeys), m = measure(between);
    const maxP = a.maxP, maxDeg = a.maxDeg, at = a.at;
    out.push({ clip: anim.getName(), tracks: tracks.length, maxPosErr: maxP, maxRotDeg: maxDeg, worst: at, betweenKeysPosErr: m.maxP, betweenKeysRotDeg: m.maxDeg, betweenWorst: m.at });
  }
  return out;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const arg = process.argv[2];
  const fg = arg.endsWith('.json') ? (() => { const d = JSON.parse(fs.readFileSync(arg, 'utf8')); return new Forge(d.name || path.basename(arg), d); })() : openDoc(arg);
  for (const r of await glbCheck(fg)) console.log(`${r.clip}: ${r.tracks} tracks; on the baked keys max bone error ${r.maxPosErr.toExponential(2)} m / ${r.maxRotDeg.toFixed(4)} deg` + (r.worst ? ` (${r.worst.bone} t=${r.worst.t.toFixed(2)})` : '') + `; between keys ${r.betweenKeysPosErr.toExponential(2)} m / ${r.betweenKeysRotDeg.toFixed(3)} deg (bake resolution${r.betweenWorst ? `, worst ${r.betweenWorst.bone} t=${r.betweenWorst.t.toFixed(3)}` : ''})`);
}
