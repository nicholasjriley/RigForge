// neckbeak: measure a bird's neck and beak on the skinned mesh, in the bind pose and through its clips.
//
// NECK (bones neck_1..neck_N, then head): cross-sections perpendicular to a smoothed chain tangent, `rays` rays each
// cast from the chain onto the flesh that the neck bones own. Per station: the median radius, the radius per ray
// direction, and the section's centre offset from the chain. The exposed neck (where it leaves the body) is compared
// with a smooth fit of itself:
//   lump    = the biggest bulge or pinch of the median radius against the fit, as a share of the fitted radius
//   blob    = the same along any one ray direction (a one-sided swelling or dent)
//   offset  = the biggest jump of the section centre from one station to the next, as a share of the radius (a kink
//             or a step where neck meets body or skull), and `outside` = stations whose chain point is not inside
//             the flesh (the skeleton runs outside the neck)
// BEAK (parts named bill* / jaw* / beak* / mandible*): its base (the end nearest the skull joint) and tip (farthest)
//   yaw     = degrees the bill points off the bird's centre plane (bind: the bird faces +Z, x = 0 is the middle)
//   lateral = the tip's and the base's distance off the centre plane, as a share of the bill length
//   gap     = the bill's nearest distance to the head flesh (a gap = it floats), per pose
//   smear   = in a clip, how far a bill vertex leaves the place its own bone carries it to (weights leaking into the
//             neck stretch the beak), as a share of the bill length
// measureNeckBeakGlb(bytes, opts) reads a GLB (rig-forge export, or a slimmed copy: quantized attributes are
// denormalised) and plays its clips in plain maths, so it measures exactly what a game loads.
import * as THREE from 'three';

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const norm = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const r3 = (x) => Math.round(x * 1000) / 1000;
const median = (a) => { if (!a.length) return NaN; const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

// lump 0.08: the necks fixed by a smaller neck blend measured 0.11-0.12 before and 0.03-0.06 after (flamingo, ostrich,
// emu, heron). blob and the neck tests in clip poses are warnings: wattles, ruffs and collars are one-sided on purpose,
// and a neck folded onto itself (a heron in flight) defeats the cross-sections; look at those in a contact sheet.
export const NECK_LIMITS = { lump: 0.08, blob: 0.3, offset: 0.35, yaw: 5, lateral: 0.04, gap: 0.01, smear: 0.04 };
export const BILL_PART = /^(bill|jaw|beak|mandible|upper_bill|lower_bill)/i;

// ---------- geometry ----------
// Möller–Trumbore: distance along the ray to the triangle, or Infinity
function rayTri(o, d, P, ia, ib, ic) {
  const ax = P[ia * 3], ay = P[ia * 3 + 1], az = P[ia * 3 + 2];
  const e1x = P[ib * 3] - ax, e1y = P[ib * 3 + 1] - ay, e1z = P[ib * 3 + 2] - az;
  const e2x = P[ic * 3] - ax, e2y = P[ic * 3 + 1] - ay, e2z = P[ic * 3 + 2] - az;
  const px = d[1] * e2z - d[2] * e2y, py = d[2] * e2x - d[0] * e2z, pz = d[0] * e2y - d[1] * e2x;
  const det = e1x * px + e1y * py + e1z * pz;
  if (Math.abs(det) < 1e-12) return Infinity;
  const inv = 1 / det, tx = o[0] - ax, ty = o[1] - ay, tz = o[2] - az;
  const u = (tx * px + ty * py + tz * pz) * inv; if (u < 0 || u > 1) return Infinity;
  const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x;
  const v = (d[0] * qx + d[1] * qy + d[2] * qz) * inv; if (v < 0 || u + v > 1) return Infinity;
  const t = (e2x * qx + e2y * qy + e2z * qz) * inv;
  return t > 1e-7 ? t : Infinity;
}

// squared distance from p to triangle abc (Ericson, Real-Time Collision Detection 5.1.5)
function pointTri2(p, a, b, c) {
  const ab = sub(b, a), ac = sub(c, a), ap = sub(p, a);
  const d1 = dot(ab, ap), d2 = dot(ac, ap); if (d1 <= 0 && d2 <= 0) return dot(ap, ap);
  const bp = sub(p, b), d3 = dot(ab, bp), d4 = dot(ac, bp); if (d3 >= 0 && d4 <= d3) return dot(bp, bp);
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) { const v = d1 / (d1 - d3), q = sub(p, add(a, mul(ab, v))); return dot(q, q); }
  const cp = sub(p, c), d5 = dot(ab, cp), d6 = dot(ac, cp); if (d6 >= 0 && d5 <= d6) return dot(cp, cp);
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) { const w = d2 / (d2 - d6), q = sub(p, add(a, mul(ac, w))); return dot(q, q); }
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) { const w = (d4 - d3) / ((d4 - d3) + (d5 - d6)), q = sub(p, add(b, mul(sub(c, b), w))); return dot(q, q); }
  const den = 1 / (va + vb + vc), v = vb * den, w = vc * den, q = sub(p, add(a, add(mul(ab, v), mul(ac, w))));
  return dot(q, q);
}

// least-squares polynomial fit y(x) of degree deg (normal equations; x in 0..1, so it is well conditioned)
function polyFit(xs, ys, deg) {
  const n = deg + 1, A = Array.from({ length: n }, () => new Float64Array(n + 1));
  for (let i = 0; i < xs.length; i++) {
    const pw = [1]; for (let k = 1; k < 2 * n; k++) pw.push(pw[k - 1] * xs[i]);
    for (let r = 0; r < n; r++) { for (let c = 0; c < n; c++) A[r][c] += pw[r + c]; A[r][n] += ys[i] * pw[r]; }
  }
  for (let c = 0; c < n; c++) { // Gauss-Jordan with partial pivoting
    let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    [A[c], A[p]] = [A[p], A[c]];
    const v = A[c][c] || 1e-12;
    for (let k = c; k <= n; k++) A[c][k] /= v;
    for (let r = 0; r < n; r++) if (r !== c) { const f = A[r][c]; for (let k = c; k <= n; k++) A[r][k] -= f * A[c][k]; }
  }
  const co = A.map((row) => row[n]);
  return (x) => { let y = 0, p = 1; for (const c of co) { y += c * p; p *= x; } return y; };
}

// ---------- the neck ----------
// mesh: {P: Float32Array posed positions, I: index array} (the flesh the neck bones own)
// chain: [neck_1 head, neck_2 head, ..., head head] world points; side: a world vector roughly across the bird (+X)
export function neckProfile(mesh, chain, { stations = 40, rays = 24, side = [1, 0, 0], edge = 0 } = {}) {
  const segs = [];
  let L = 0;
  for (let i = 0; i + 1 < chain.length; i++) { const d = sub(chain[i + 1], chain[i]), l = len(d); segs.push({ a: chain[i], d: norm(d), l, s0: L }); L += l; }
  if (!segs.length || L <= 0) return null;
  // triangles near the chain (inside a capsule round it) only
  const { P, I } = mesh, reach = Math.max(0.6 * L, 4 * edge);
  const tris = [], tpart = [];
  for (let t = 0; t < I.length; t += 3) {
    const c = [(P[I[t] * 3] + P[I[t + 1] * 3] + P[I[t + 2] * 3]) / 3, (P[I[t] * 3 + 1] + P[I[t + 1] * 3 + 1] + P[I[t + 2] * 3 + 1]) / 3, (P[I[t] * 3 + 2] + P[I[t + 1] * 3 + 2] + P[I[t + 2] * 3 + 2]) / 3];
    let best = Infinity;
    for (const s of segs) { const u = Math.max(0, Math.min(s.l, dot(sub(c, s.a), s.d))); best = Math.min(best, len(sub(c, add(s.a, mul(s.d, u))))); }
    if (best < reach) { tris.push(I[t], I[t + 1], I[t + 2]); tpart.push(mesh.T ? mesh.T[t / 3] : 0); }
  }
  // stations: the point on the chain, a tangent blended across each joint (half a bone either side), a frame carried
  // along the chain (parallel transport) so ray k looks the same way on the bird at every station
  const out = [];
  let e1 = null;
  for (let j = 0; j < stations; j++) {
    const s = ((j + 0.5) / stations) * L;
    let i = segs.findIndex((g) => s <= g.s0 + g.l); if (i < 0) i = segs.length - 1;
    const g = segs[i], f = (s - g.s0) / g.l, at = add(g.a, mul(g.d, s - g.s0));
    let tan = g.d;
    if (f < 0.5 && i > 0) tan = norm(add(mul(segs[i - 1].d, 0.5 - f), mul(g.d, 0.5 + f)));
    else if (f > 0.5 && i + 1 < segs.length) tan = norm(add(mul(g.d, 1.5 - f), mul(segs[i + 1].d, f - 0.5)));
    const ref = e1 || side;
    e1 = norm(sub(ref, mul(tan, dot(ref, tan))));
    const e2 = cross(tan, e1);
    const r = new Array(rays).fill(Infinity), hits = [];
    for (let k = 0; k < rays; k++) {
      const a = (2 * Math.PI * k) / rays, d = add(mul(e1, Math.cos(a)), mul(e2, Math.sin(a)));
      let tmin = Infinity;
      for (let q = 0; q < tris.length; q += 3) { const t = rayTri(at, d, P, tris[q], tris[q + 1], tris[q + 2]); if (t < tmin) tmin = t; }
      // inside the flesh every ray leaves through the surface; count crossings on one ray to tell inside from outside
      r[k] = tmin; if (tmin < Infinity) hits.push(add(at, mul(d, tmin)));
    }
    // inside test on ray 0: an odd number of crossings of any one closed part = inside that part
    // (on a skew direction: a ray along a mesh seam would count the edge's two triangles, or neither)
    const cross0 = new Map(), d0 = norm(add(mul(e1, Math.cos(0.377)), mul(e2, Math.sin(0.377))));
    for (let q = 0; q < tris.length; q += 3) if (rayTri(at, d0, P, tris[q], tris[q + 1], tris[q + 2]) < Infinity) cross0.set(tpart[q / 3], (cross0.get(tpart[q / 3]) || 0) + 1);
    const fin = r.filter((x) => x < Infinity);
    const c = hits.length ? mul(hits.reduce(add, [0, 0, 0]), 1 / hits.length) : at;
    out.push({ s: s / L, at, tan, e1, e2, r, rMed: median(fin), miss: rays - fin.length, inside: [...cross0.values()].some((c) => c % 2 === 1), center: c, off: sub(c, at) });
  }
  return { L, stations: out };
}

// the exposed neck: from where the radius first drops under `k` times the upper neck's median radius to the end
function exposedFrom(st, k = 1.6) {
  const upper = median(st.filter((x) => x.s >= 0.5 && x.rMed < Infinity && !Number.isNaN(x.rMed)).map((x) => x.rMed));
  let j0 = 0;
  for (let j = 0; j < st.length; j++) if (!(st[j].rMed <= k * upper)) j0 = j + 1;
  return Math.min(j0, st.length - 4);
}

// lumps on a profile. A neck of N tapered capsules swells (or pinches) once per bone, so each station is compared
// with the mean over one bone length centred on it: that mean is blind to anything repeating once per bone, which is
// exactly the lump. Only the exposed neck counts: from where it leaves the body to one radius short of the skull
// (the head's own swell is not a lump). `shape` is the residual against a cubic fit, for information.
export function neckScore(prof, { boneLen = null } = {}) {
  const st = prof.stations, j0 = Math.max(0, exposedFrom(st));
  let ex = st.slice(j0).filter((x) => Number.isFinite(x.rMed));
  if (ex.length >= 6) { const rEnd = median(ex.slice(-Math.max(3, ex.length >> 3)).map((x) => x.rMed)); ex = ex.filter((x) => x.s <= 1 - rEnd / prof.L); }
  if (ex.length < 6) return { exposed: 0, lump: 0, blob: 0, offset: 0, outside: 0, shape: 0 };
  const h = (boneLen ?? prof.L / 4) / prof.L / 2, s0 = ex[0].s, s1 = ex[ex.length - 1].s;
  const win = (j, get) => { let a = 0, n = 0; for (const y of ex) if (Math.abs(y.s - ex[j].s) <= h + 1e-9) { const v = get(y); if (Number.isFinite(v)) { a += v; n++; } } return n ? a / n : NaN; };
  let lump = 0, lumpAt = null, blob = 0, blobAt = null;
  const K = ex[0].r.length;
  for (let j = 0; j < ex.length; j++) {
    const x = ex[j];
    if (x.s - h < s0 - 1e-9 || x.s + h > s1 + 1e-9) continue; // a full bone either side, inside the exposed neck
    const m = win(j, (y) => y.rMed), e = (x.rMed - m) / m;
    if (Math.abs(e) > Math.abs(lump)) { lump = e; lumpAt = x.s; }
    for (let k = 0; k < K; k++) {
      if (!Number.isFinite(x.r[k])) continue;
      const mk = win(j, (y) => y.r[k]), ek = (x.r[k] - mk) / m;
      if (Math.abs(ek) > Math.abs(blob)) { blob = ek; blobAt = { s: x.s, ray: k }; }
    }
  }
  const fit = polyFit(ex.map((x) => x.s), ex.map((x) => x.rMed), 3);
  let shape = 0; for (const x of ex) { const e = (x.rMed - fit(x.s)) / fit(x.s); if (Math.abs(e) > Math.abs(shape)) shape = e; }
  // the section centre's step from one station to the next (a kink or a sideways step), as a share of the radius
  let offset = 0, offsetAt = null;
  for (let j = 1; j < ex.length; j++) {
    const step = len(sub(ex[j].off, ex[j - 1].off)) / Math.max(ex[j].rMed, 1e-6);
    if (step > offset) { offset = step; offsetAt = ex[j].s; }
  }
  const outside = ex.filter((x) => !x.inside).length;
  return { exposed: r3(s1 - s0), lump: r3(lump), lumpAt: lumpAt && r3(lumpAt), blob: r3(blob), blobAt: blobAt && { s: r3(blobAt.s), ray: blobAt.ray }, shape: r3(shape), offset: r3(offset), offsetAt: offsetAt && r3(offsetAt), outside };
}

// ---------- the beak ----------
// bill: {P, I, n} posed vertices of the bill parts; head: the flesh mesh {P, I}; skull: the head bone's head (world)
export function beakMetrics(bill, head, skull, { bind = true } = {}) {
  const n = bill.P.length / 3, V = (i) => [bill.P[i * 3], bill.P[i * 3 + 1], bill.P[i * 3 + 2]];
  const ds = Array.from({ length: n }, (_, i) => len(sub(V(i), skull)));
  const order = ds.map((d, i) => [d, i]).sort((a, b) => a[0] - b[0]);
  // base and tip: the middle of the box round the nearest / farthest vertices (a box middle does not lean toward the
  // side the simplifier happened to leave more vertices on)
  const mid = (pts) => { const lo = [...pts[0]], hi = [...pts[0]]; for (const p of pts) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], p[k]); hi[k] = Math.max(hi[k], p[k]); } return mul(add(lo, hi), 0.5); };
  const near = order.slice(0, Math.max(3, Math.round(n * 0.2))).map(([, i]) => V(i));
  const far = order.slice(-Math.max(3, Math.round(n * 0.12))).map(([, i]) => V(i));
  const base = mid(near), tip = mid(far);
  const dir = sub(tip, base), bl = len(dir);
  const out = { len: r3(bl), base: base.map(r3), tip: tip.map(r3) };
  if (bind) {
    out.yaw = r3(Math.atan2(dir[0], Math.hypot(dir[1], dir[2])) * 180 / Math.PI);
    out.pitch = r3(Math.atan2(-dir[1], dir[2]) * 180 / Math.PI); // + = bill down
    out.lateral = r3(Math.max(Math.abs(tip[0]), Math.abs(base[0])) / Math.max(bl, 1e-6));
  }
  // the gap: nearest distance from any bill vertex to the head flesh (only triangles near the bill base are tried)
  const reach = bl * 1.2 + 0.05, tris = [];
  for (let t = 0; t < head.I.length; t += 3) { // a triangle whose nearest corner is in reach (big triangles count too)
    let dmin = Infinity;
    for (let k = 0; k < 3; k++) { const a = head.I[t + k] * 3; dmin = Math.min(dmin, len(sub([head.P[a], head.P[a + 1], head.P[a + 2]], base))); }
    if (dmin < reach * 2) tris.push(head.I[t], head.I[t + 1], head.I[t + 2]);
  }
  let g2 = Infinity;
  const H = (i) => [head.P[i * 3], head.P[i * 3 + 1], head.P[i * 3 + 2]];
  for (let i = 0; i < n; i++) {
    if (ds[i] > order[Math.round(n * 0.6)][0]) continue; // the half of the bill nearest the skull
    const p = V(i);
    for (let q = 0; q < tris.length; q += 3) { const d2 = pointTri2(p, H(tris[q]), H(tris[q + 1]), H(tris[q + 2])); if (d2 < g2) g2 = d2; }
  }
  // a bill sunk into the face has vertices inside the head flesh: that is attached, whatever the vertex spacing
  const inside = (p) => {
    const cnt = new Map(), d = [0.267, 0.534, 0.802];
    for (let t = 0; t < head.I.length; t += 3) if (rayTri(p, d, head.P, head.I[t], head.I[t + 1], head.I[t + 2]) < Infinity) { const k = head.T ? head.T[t / 3] : 0; cnt.set(k, (cnt.get(k) || 0) + 1); }
    return [...cnt.values()].some((c) => c % 2 === 1);
  };
  let sunk = 0;
  for (const [, i] of order.slice(0, Math.max(3, Math.round(n * 0.3)))) if (inside(V(i))) sunk++;
  out.sunk = sunk;
  out.gap = sunk ? 0 : tris.length ? r3(Math.sqrt(g2)) : null;
  return out;
}

// ---------- GLB reading and skinning ----------
function accessorArray(acc) {
  if (!acc) return null;
  const n = acc.getCount(), k = acc.getElementSize(), out = new Float32Array(n * k), el = [];
  for (let i = 0; i < n; i++) { acc.getElement(i, el); for (let j = 0; j < k; j++) out[i * k + j] = el[j]; }
  return out;
}

async function readGlb(bytes) {
  const { NodeIO } = await import('@gltf-transform/core');
  const io = new NodeIO();
  try {
    const ext = await import('@gltf-transform/extensions');
    io.registerExtensions(ext.ALL_EXTENSIONS);
    try { const { MeshoptDecoder } = await import('meshoptimizer'); await MeshoptDecoder.ready; io.registerDependencies({ 'meshopt.decoder': MeshoptDecoder }); } catch {}
  } catch {}
  return io.readBinary(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes));
}

// the GLB as a posable model: node tree (three.js objects, exactly as GLTFLoader builds it), skinned parts, clips
export async function loadGlbModel(bytes) {
  const gdoc = await readGlb(bytes), root = gdoc.getRoot();
  const objs = new Map(), scene = new THREE.Object3D();
  for (const n of root.listNodes()) {
    const o = new THREE.Object3D(); o.name = n.getName();
    o.position.fromArray(n.getTranslation()); o.quaternion.fromArray(n.getRotation()); o.scale.fromArray(n.getScale());
    objs.set(n, o);
  }
  for (const n of root.listNodes()) (n.getParentNode() ? objs.get(n.getParentNode()) : scene).add(objs.get(n));
  const byName = new Map([...objs.values()].map((o) => [o.name, o]));
  const parts = [];
  for (const n of root.listNodes()) {
    const mesh = n.getMesh(), skin = n.getSkin();
    if (!mesh) continue;
    const joints = skin ? skin.listJoints().map((j) => objs.get(j)) : null;
    const ibm = skin ? accessorArray(skin.getInverseBindMatrices()) : null;
    for (const prim of mesh.listPrimitives()) {
      const ex = prim.getExtras() || {};
      const P = accessorArray(prim.getAttribute('POSITION')), J = accessorArray(prim.getAttribute('JOINTS_0')), W = accessorArray(prim.getAttribute('WEIGHTS_0'));
      const I = prim.getIndices() ? Array.from(prim.getIndices().getArray()) : Array.from({ length: P.length / 3 }, (_, i) => i);
      parts.push({ name: ex.part || mesh.getName() || n.getName(), rigid: !!ex.rigid, node: objs.get(n), P, I, J, W, joints, ibm: ibm && Array.from({ length: joints.length }, (_, j) => new THREE.Matrix4().fromArray(ibm, j * 16)) });
    }
  }
  const clips = root.listAnimations().map((anim) => {
    const tracks = anim.listChannels().map((ch) => {
      const s = ch.getSampler(), name = ch.getTargetNode().getName(), path = ch.getTargetPath();
      const T = Array.from(accessorArray(s.getInput())), Vv = Array.from(accessorArray(s.getOutput()));
      return path === 'rotation' ? new THREE.QuaternionKeyframeTrack(`${name}.quaternion`, T, Vv) : new THREE.VectorKeyframeTrack(`${name}.${path === 'scale' ? 'scale' : 'position'}`, T, Vv);
    });
    return { name: anim.getName(), clip: new THREE.AnimationClip(anim.getName(), -1, tracks), loop: anim.getExtras()?.loop !== false };
  });
  const rest = new Map([...objs.values()].map((o) => [o, { p: o.position.clone(), q: o.quaternion.clone(), s: o.scale.clone() }]));
  return { scene, byName, parts, clips, rest, meta: root.getDefaultScene()?.getExtras()?.rigforge || null };
}

// pose the model (clip name + time, or null for the bind pose) and return skinned positions per part
export function poseGlb(M, clipName = null, t = 0) {
  for (const [o, r] of M.rest) { o.position.copy(r.p); o.quaternion.copy(r.q); o.scale.copy(r.s); }
  if (clipName) {
    const c = M.clips.find((x) => x.name === clipName);
    const mixer = new THREE.AnimationMixer(M.scene), action = mixer.clipAction(c.clip);
    if (!c.loop) { action.setLoop(THREE.LoopOnce, 1); action.clampWhenFinished = true; }
    action.play(); mixer.setTime(t);
  }
  M.scene.updateMatrixWorld(true);
  const m = new THREE.Matrix4(), v = new THREE.Vector3(), acc = new THREE.Vector3();
  const out = new Map();
  for (const p of M.parts) {
    const n = p.P.length / 3, Q = new Float32Array(n * 3);
    if (!p.joints) { for (let i = 0; i < n; i++) { v.fromArray(p.P, i * 3).applyMatrix4(p.node.matrixWorld); v.toArray(Q, i * 3); } out.set(p, Q); continue; }
    const BM = p.joints.map((j, k) => new THREE.Matrix4().multiplyMatrices(j.matrixWorld, p.ibm[k]));
    for (let i = 0; i < n; i++) {
      acc.set(0, 0, 0);
      let wsum = 0;
      for (let k = 0; k < 4; k++) {
        const w = p.W[i * 4 + k]; if (!w) continue;
        v.fromArray(p.P, i * 3).applyMatrix4(BM[p.J[i * 4 + k]]); acc.addScaledVector(v, w); wsum += w;
      }
      if (wsum > 0 && Math.abs(wsum - 1) > 1e-3) acc.multiplyScalar(1 / wsum);
      acc.toArray(Q, i * 3);
    }
    out.set(p, Q);
  }
  return out;
}
const worldPos = (o) => { const v = new THREE.Vector3(); o.getWorldPosition(v); return [v.x, v.y, v.z]; };

// dominant joint (node) per vertex of a part
function dominantNode(p, i) { let w = 0, j = -1; for (let k = 0; k < 4; k++) if (p.W[i * 4 + k] > w) { w = p.W[i * 4 + k]; j = p.J[i * 4 + k]; } return j < 0 ? null : p.joints[j]; }

// the whole measurement: bind pose + `frames` poses of each clip
export async function measureNeckBeakGlb(bytes, { clips = null, frames = 6, stations = null, rays = 24, limits = NECK_LIMITS } = {}) {
  const M = await loadGlbModel(bytes);
  const neckNodes = [...M.byName.keys()].filter((n) => /^neck_\d+$/.test(n)).sort((a, b) => +a.split('_')[1] - +b.split('_')[1]).map((n) => M.byName.get(n));
  const headN = M.byName.get('head'), jawN = M.byName.get('jaw');
  if (!neckNodes.length || !headN) return { error: 'no neck_1.. / head bones: not a bird skeleton' };
  const isNeck = (o) => o && (neckNodes.includes(o) || o === headN);
  // the flesh the neck runs through: parts with a real share of vertices owned by the neck bones or the head
  const fleshParts = M.parts.filter((p) => p.joints && !p.rigid && !BILL_PART.test(p.name) && !/eye|pupil|iris|collar|band/i.test(p.name)).map((p) => {
    let k = 0; const n = p.P.length / 3; for (let i = 0; i < n; i++) if (isNeck(dominantNode(p, i))) k++; return { p, k, n };
  }).filter((x) => x.k >= 20 || x.k > 0.1 * x.n).map((x) => x.p);
  const billParts = M.parts.filter((p) => BILL_PART.test(p.name));
  const voxel = M.meta?.edge ?? null;
  const merged = (posed, list) => {
    let nv = 0, ni = 0; for (const p of list) { nv += p.P.length; ni += p.I.length; }
    const P = new Float32Array(nv), I = new Uint32Array(ni), T = new Uint16Array(ni / 3); let ov = 0, oi = 0;
    list.forEach((p, pi) => { P.set(posed.get(p), ov); for (let k = 0; k < p.I.length; k++) I[oi + k] = p.I[k] + ov / 3; T.fill(pi, oi / 3, (oi + p.I.length) / 3); ov += p.P.length; oi += p.I.length; });
    return { P, I, T, nParts: list.length };
  };
  // bind: bill vertices in their own bone's frame, for the smear test
  const bind = poseGlb(M, null);
  const billLocal = new Map();
  for (const p of billParts) {
    const Q = bind.get(p), L = new Float32Array(Q.length), v = new THREE.Vector3();
    const own = []; for (let i = 0; i < Q.length / 3; i++) { const o = p.joints ? dominantNode(p, i) : p.node; own.push(o === jawN ? jawN : headN); }
    const inv = new Map([[headN, headN.matrixWorld.clone().invert()], ...(jawN ? [[jawN, jawN.matrixWorld.clone().invert()]] : [])]);
    for (let i = 0; i < Q.length / 3; i++) { v.fromArray(Q, i * 3).applyMatrix4(inv.get(own[i])); v.toArray(L, i * 3); }
    billLocal.set(p, { L, own });
  }
  const want = clips || M.clips.map((c) => c.name);
  const poses = [{ clip: null, t: 0 }];
  for (const name of want) {
    const c = M.clips.find((x) => x.name === name); if (!c) continue;
    const D = c.clip.duration;
    for (let f = 0; f < frames; f++) poses.push({ clip: name, t: c.loop ? (D * f) / frames : (D * f) / Math.max(1, frames - 1) });
  }
  const rows = [];
  let bindBeak = null, bindNeck = null;
  for (const ps of poses) {
    const posed = ps.clip ? poseGlb(M, ps.clip, ps.t) : bind;
    const chain = [...neckNodes, headN].map(worldPos);
    const flesh = merged(posed, fleshParts);
    const side = (() => { const v = new THREE.Vector3(1, 0, 0); const q = new THREE.Quaternion(); neckNodes[0].parent.getWorldQuaternion(q); v.applyQuaternion(q); return [v.x, v.y, v.z]; })();
    const prof = neckProfile(flesh, chain, { stations: stations ?? Math.max(40, 12 * neckNodes.length), rays, side, edge: voxel || 0 });
    const neck = prof ? neckScore(prof, { boneLen: prof.L / neckNodes.length }) : null;
    // joint bends along the chain (degrees between consecutive bones; chest -> neck_1 -> ... -> head -> bill)
    const bends = [];
    for (let i = 1; i + 1 < chain.length; i++) bends.push(Math.round(Math.acos(Math.max(-1, Math.min(1, dot(norm(sub(chain[i], chain[i - 1])), norm(sub(chain[i + 1], chain[i])))))) * 180 / Math.PI));
    let beak = null;
    if (billParts.length) {
      const upper = billParts.filter((p) => !/jaw|lower/i.test(p.name)), lower = billParts.filter((p) => /jaw|lower/i.test(p.name));
      const bm = merged(posed, upper.length ? upper : billParts);
      beak = beakMetrics(bm, flesh, worldPos(headN), { bind: !ps.clip });
      if (lower.length) { const jm = merged(posed, lower); beak.jawGap = beakMetrics(jm, flesh, worldPos(headN), { bind: false }).gap; }
      // smear: posed bill vertex vs its bone carrying the bind vertex rigidly
      let sm = 0; const v = new THREE.Vector3();
      for (const p of billParts) { const Q = posed.get(p), { L, own } = billLocal.get(p); for (let i = 0; i < Q.length / 3; i++) { v.fromArray(L, i * 3).applyMatrix4(own[i].matrixWorld); sm = Math.max(sm, Math.hypot(v.x - Q[i * 3], v.y - Q[i * 3 + 1], v.z - Q[i * 3 + 2])); } }
      beak.smear = r3(sm / Math.max(beak.len, 1e-6));
    }
    const row = { clip: ps.clip, t: r3(ps.t), neck, bends, beak };
    if (!ps.clip) { bindNeck = prof; bindBeak = beak; row.profile = prof.stations.map((x) => ({ s: r3(x.s), r: r3(x.rMed), in: x.inside })); }
    rows.push(row);
  }
  // verdicts
  const fails = [];
  const tol = (k) => limits[k];
  const scale = bindBeak?.len || 1;
  for (const r of rows) {
    const tag = r.clip ? `${r.clip}@${r.t}` : 'bind';
    if (r.neck && neckNodes.length >= 3) { // a two-bone neck is buried in the head and breast feathers: no exposed neck to profile
      const sev = r.clip ? 'warn' : 'fail';
      if (Math.abs(r.neck.lump) > tol('lump')) fails.push({ code: 'neck-lump', severity: sev, at: tag, value: r.neck.lump, where: r.neck.lumpAt });
      if (Math.abs(r.neck.blob) > tol('blob')) fails.push({ code: 'neck-blob', severity: 'warn', at: tag, value: r.neck.blob, where: r.neck.blobAt });
      if (r.neck.offset > tol('offset')) fails.push({ code: 'neck-kink', severity: sev, at: tag, value: r.neck.offset, where: r.neck.offsetAt });
      if (r.neck.outside > 2) fails.push({ code: 'neck-outside', severity: sev, at: tag, value: r.neck.outside });
    }
    if (r.beak) {
      if (!r.clip && Math.abs(r.beak.yaw) > tol('yaw')) fails.push({ code: 'beak-yaw', severity: 'fail', at: tag, value: r.beak.yaw });
      if (!r.clip && r.beak.lateral > tol('lateral')) fails.push({ code: 'beak-off-centre', severity: 'fail', at: tag, value: r.beak.lateral });
      const gtol = Math.max(tol('gap') * scale * 4, (voxel || 0) * 1.5, 0.004);
      if (r.beak.gap != null && r.beak.gap > gtol) fails.push({ code: 'beak-gap', severity: 'fail', at: tag, value: r.beak.gap, limit: r3(gtol) });
      if (r.beak.jawGap != null && r.beak.jawGap > gtol) fails.push({ code: 'jaw-gap', severity: 'fail', at: tag, value: r.beak.jawGap, limit: r3(gtol) });
      if (r.beak.smear > tol('smear')) fails.push({ code: 'beak-smear', severity: 'fail', at: tag, value: r.beak.smear });
    }
  }
  // one line per code: the worst instance
  const worst = new Map();
  for (const f of fails) { const key = `${f.code}:${f.severity}`, w = worst.get(key); if (!w || Math.abs(f.value) > Math.abs(w.value)) worst.set(key, { ...f, count: (w?.count || 0) + 1 }); else w.count++; }
  return {
    neckBones: neckNodes.length, billParts: billParts.map((p) => p.name), fleshParts: fleshParts.map((p) => p.name), neckLength: bindNeck ? r3(bindNeck.L) : null,
    bind: rows[0], poses: rows.length, worst: Object.fromEntries(['lump', 'blob', 'offset'].map((k) => [k, rows.reduce((m, r) => (r.neck && Math.abs(r.neck[k]) > Math.abs(m) ? r.neck[k] : m), 0)])),
    fails: [...worst.values()].sort((a, b) => (a.severity === 'fail' ? 0 : 1) - (b.severity === 'fail' ? 0 : 1)), ok: ![...worst.values()].some((f) => f.severity === 'fail'), rows,
  };
}
