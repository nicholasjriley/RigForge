// Physics colliders: per-bone hitboxes / ragdoll bodies fitted to the skin each bone drives, an upright character
// controller capsule, masses, ragdoll joints with limits, and the overlapping pairs a ragdoll must not collide.
// Written into the GLB as OMI_physics_shape + OMI_physics_body (Godot imports these natively; Stage 1 proposal) and/or
// KHR_implicit_shapes + KHR_physics_rigid_bodies (release candidate / draft), always mirrored in node extras, and as
// a sidecar <doc>.colliders.json any engine can read.
// Conventions (OMI): a capsule's height is the MID-height (between the cap centres) along its node's local +Y; boxes
// take full size. Collider nodes are children of their bone nodes, so they follow every animation.
import { add, sub, dot, cross, norm, len, closestName } from './math.js';
import { axisOf } from './rig.js';
// (romFor comes in as a parameter: importing check.js here would make an ops -> colliders -> check -> ops cycle)

const pct = (arr, q) => { if (!arr.length) return 0; const a = Float64Array.from(arr).sort(); return a[Math.min(a.length - 1, Math.max(0, Math.round(q * (a.length - 1))))]; };
function fromTo(a, b) {
  const d = dot(a, b);
  if (d < -0.999999) { const ax = norm(Math.abs(a[0]) < 0.9 ? cross(a, [1, 0, 0]) : cross(a, [0, 1, 0])); return [ax[0], ax[1], ax[2], 0]; }
  const c = cross(a, b), q = [c[0], c[1], c[2], 1 + d], l = Math.hypot(...q);
  return q.map((x) => x / l);
}
// quaternion of the frame whose columns are (x, y, z) unit axes
function frameQuat(x, y, z) {
  const m00 = x[0], m01 = y[0], m02 = z[0], m10 = x[1], m11 = y[1], m12 = z[1], m20 = x[2], m21 = y[2], m22 = z[2], tr = m00 + m11 + m22;
  let q;
  if (tr > 0) { const s = Math.sqrt(tr + 1) * 2; q = [(m21 - m12) / s, (m02 - m20) / s, (m10 - m01) / s, 0.25 * s]; }
  else if (m00 > m11 && m00 > m22) { const s = Math.sqrt(1 + m00 - m11 - m22) * 2; q = [0.25 * s, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s]; }
  else if (m11 > m22) { const s = Math.sqrt(1 + m11 - m00 - m22) * 2; q = [(m01 + m10) / s, 0.25 * s, (m12 + m21) / s, (m02 - m20) / s]; }
  else { const s = Math.sqrt(1 + m22 - m00 - m11) * 2; q = [(m02 + m20) / s, (m12 + m21) / s, 0.25 * s, (m10 - m01) / s]; }
  const l = Math.hypot(...q); return q.map((v) => v / l);
}
const r4 = (x) => Math.round(x * 1e4) / 1e4;
// principal axes of a point cloud (Jacobi on the 3x3 covariance): [{v, s}] sorted by spread, largest first
function pca(P) {
  const c = [0, 1, 2].map((k) => P.reduce((a, p) => a + p[k], 0) / P.length);
  const A = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (const p of P) for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) A[i][j] += (p[i] - c[i]) * (p[j] - c[j]);
  const V = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  for (let sweep = 0; sweep < 12; sweep++) for (const [p, q] of [[0, 1], [0, 2], [1, 2]]) {
    if (Math.abs(A[p][q]) < 1e-14) continue;
    const th = 0.5 * Math.atan2(2 * A[p][q], A[q][q] - A[p][p]), cs = Math.cos(th), sn = Math.sin(th);
    for (let k = 0; k < 3; k++) { const a = A[k][p], b = A[k][q]; A[k][p] = cs * a - sn * b; A[k][q] = sn * a + cs * b; }
    for (let k = 0; k < 3; k++) { const a = A[p][k], b = A[q][k]; A[p][k] = cs * a - sn * b; A[q][k] = sn * a + cs * b; }
    for (let k = 0; k < 3; k++) { const a = V[k][p], b = V[k][q]; V[k][p] = cs * a - sn * b; V[k][q] = sn * a + cs * b; }
  }
  return { c, axes: [0, 1, 2].map((i) => ({ v: [V[0][i], V[1][i], V[2][i]], s: A[i][i] })).sort((a, b) => b.s - a.s) };
}
// enclosed volume of a closed triangle mesh (divergence theorem); level-set flesh and CSG solids are closed
function meshVolume(X, I) {
  let v = 0;
  for (let t = 0; t < I.length; t += 3) { const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3; v += (X[a] * (X[b + 1] * X[c + 2] - X[b + 2] * X[c + 1]) - X[a + 1] * (X[b] * X[c + 2] - X[b + 2] * X[c]) + X[a + 2] * (X[b] * X[c + 1] - X[b + 1] * X[c])) / 6; }
  return Math.abs(v);
}
// "did you mean" for a bone pattern: a glob like 'uperArm*' is matched on the name prefixes ('upperArm*')
function patternHint(g, names) {
  if (!/[*?]/.test(g)) return closestName(g, names);
  const m = /^([^*?]+)\*$/.exec(g);
  if (!m) return null;
  const lit = m[1], pre = [...new Set(names.flatMap((n) => [-1, 0, 1].map((k) => n.slice(0, lit.length + k)).filter((x) => x.length)))];
  const h = closestName(lit, pre);
  return h ? h + '*' : null;
}
const pat = (g) => new RegExp('^' + g.split('').map((ch) => (ch === '*' ? '.*' : ch === '?' ? '.' : ch.replace(/[.+^${}()|[\]\\/]/g, '\\$&'))).join('') + '$');

// ---------------------------------------------------------------- the op
export const COLLIDER_OPS = {
  add_colliders: {
    group: 'physics',
    summary: 'Physics colliders in the GLB: a capsule / sphere / box per bone fitted to the skin it drives (hitboxes, ragdoll bodies), an upright character-controller capsule, masses, and ragdoll joints with limits (from set_joint or the bone roles) in a sidecar <doc>.colliders.json. Written as OMI_physics_shape + OMI_physics_body (Godot imports them), optionally KHR_implicit_shapes + KHR_physics_rigid_bodies.',
    params: {
      bones: { type: 'strings', desc: 'Bones (patterns) to give colliders; default every bone that drives enough skin.' },
      skip: { type: 'strings', desc: 'Bones (patterns) to leave out, e.g. ["*finger*", "toes.*"].' },
      shapes: { type: 'object', desc: '{bonePattern: "capsule" | "sphere" | "box" | "none"} to override the automatic choice.' },
      density: { type: 'number', desc: 'kg per cubic metre for EVERY body, overriding the materials (default: each body\'s own material: flesh/skin/cloth 1000, wood 700, bone 1900, metals ~3000; add_material density for your own).' },
      controller: { type: 'bool', default: true, desc: 'Also an upright capsule around the whole character (character controller).' },
      format: { type: 'enum', enum: ['omi', 'khr', 'both'], default: 'omi', desc: 'omi = OMI_physics_shape/body (Godot); khr = KHR_implicit_shapes/KHR_physics_rigid_bodies (draft); both.' },
      inflate: { type: 'number', default: 1, desc: 'Scale every fitted radius/size (1.1 = generous hitboxes).' },
      props: { type: 'bool', default: true, desc: 'Solids riding a skinned bone (helmet, axe) get one box per bone, fixed to that bone\'s body, instead of being left out.' },
      propDensity: { type: 'number', desc: 'kg per cubic metre for props (exact mesh volume), overriding their materials (default: each prop\'s material: wood 700, metals ~3000).' },
    },
    example: { op: 'add_colliders', skip: ['*1.*', '*2.*', '*3.*'], controller: true },
    apply(state, p) {
      const names = state.bones.map((b) => b.name);
      // (skip patterns may match nothing: "skip fingers" on a model without fingers is fine)
      for (const g of [...(p.bones || []), ...Object.keys(p.shapes || {})]) if (!names.some((n) => pat(g).test(n))) { const h = patternHint(g, names); throw new Error(`add_colliders: no bone matches '${g}'${h ? `; did you mean '${h}'?` : ''}`); }
      for (const [g, s] of Object.entries(p.shapes || {})) if (!['capsule', 'sphere', 'box', 'none'].includes(s)) throw new Error(`add_colliders.shapes.${g}: use capsule, sphere, box or none`);
      if (!((p.density ?? 1) > 0) || !(p.inflate > 0) || !((p.propDensity ?? 1) > 0)) throw new Error('add_colliders: density, propDensity and inflate must be > 0');
      const c = { ...p }; delete c.op;
      state.colliders = c;
      return { colliders: 'on', format: c.format };
    },
  },
  remove_colliders: { group: 'physics', summary: 'No physics colliders in the GLB.', params: {}, apply(state) { delete state.colliders; } },
};

// ---------------------------------------------------------------- fitting
// ragdoll joint type + limits: set_joint wins (hinge / slide axes as world vectors at bind), else a cone from the role
function jointLimits(bone, jt, rom) {
  if (jt?.type === 'hinge') return { type: 'hinge', hingeAxis: axisOf(bone).map(r4), min: jt.min ?? -180, max: jt.max ?? 180 };
  if (jt?.type === 'slide') return { type: 'slide', slideAxis: axisOf(bone).map(r4), min: jt.min ?? 0, max: jt.max ?? 0 };
  if (jt?.type === 'fixed') return { type: 'fixed' };
  if (jt?.type === 'ball' && jt.limits) {
    const m = (k) => (jt.limits[k] ? Math.max(Math.abs(jt.limits[k][0]), Math.abs(jt.limits[k][1])) : 0);
    return { type: 'cone', swing: Math.max(m('x'), m('z')), twist: m('y'), limits: jt.limits };
  }
  return { type: 'cone', swing: rom.bend, twist: rom.twist ?? 0 };
}
// built: build() result. -> { bodies: [...], controller, joints, ignorePairs, notes }
export function fitColliders(state, built, { romFor = () => null } = {}) {
  const cfg = { inflate: 1, controller: true, format: 'omi', ...(state.colliders || {}) };
  // kg/m^3 of a vertex: its surface material's (built.materials[mats[i]].density), unless density overrides them all
  const mtab = built.materials || [];
  const rhoOf = (p, i) => cfg.density ?? (p.mats ? mtab[p.mats[i]]?.density ?? 1000 : 1000);
  const { bones, parts } = built;
  const idx = new Map(bones.map((b, i) => [b.name, i]));
  const want = (n) => (!cfg.bones || cfg.bones.some((g) => pat(g).test(n))) && !(cfg.skip || []).some((g) => pat(g).test(n));
  const forced = (n) => { for (const [g, s] of Object.entries(cfg.shapes || {})) if (pat(g).test(n)) return s; return null; };
  // points each bone dominates (its largest weight: the skin splits into one region per bone), and whether they are rigid (mechanical) parts. A solid on a bone that
  // also drives skin is a PROP (helmet, axe): it gets its own box below instead of making the head or hand bigger. A
  // solid on a bone with no skin (a robot finger) IS that bone's body.
  const pts = bones.map(() => []), rigid = new Uint8Array(bones.length), propsOf = new Map(), rhoSum = new Float64Array(bones.length);
  let lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  const skinned = new Uint8Array(bones.length);
  let fleshVol = 0; // the body's true enclosed volume: fitted shapes overlap, so their masses are scaled to this
  for (const p of parts) if (!(p.kind === 'solid' && p.bone)) for (let i = 0; i < p.positions.length / 3; i++) {
    let j = -1, w = 0;
    for (let q = 0; q < 4; q++) if (p.weights[i * 4 + q] > w) { w = p.weights[i * 4 + q]; j = p.joints[i * 4 + q]; }
    if (j >= 0 && w > 0) skinned[j] = 1;
  }
  for (const p of parts) {
    const P = p.positions, n = P.length / 3;
    for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], P[i * 3 + k]); hi[k] = Math.max(hi[k], P[i * 3 + k]); }
    if (p.kind === 'solid' && p.bone && skinned[idx.get(p.bone)] && cfg.props !== false) {
      if (!(cfg.skip || []).some((g) => pat(g).test(p.name))) (propsOf.get(p.bone) || propsOf.set(p.bone, []).get(p.bone)).push(p);
      continue;
    }
    if (p.indices) fleshVol += meshVolume(P, p.indices);
    for (let i = 0; i < n; i++) {
      let j = -1, w = 0;
      for (let q = 0; q < 4; q++) if (p.weights[i * 4 + q] > w) { w = p.weights[i * 4 + q]; j = p.joints[i * 4 + q]; }
      if (j < 0 || w <= 0) continue;
      pts[j].push([P[i * 3], P[i * 3 + 1], P[i * 3 + 2]]);
      rhoSum[j] += rhoOf(p, i);
      if (p.rigid || p.kind === 'solid') rigid[j] = 1;
    }
  }
  const bodies = [];
  // mirrored pairs (.L/.R bones that mirror across x = 0, skin of about the same size): pool both sides' points, each
  // side fitting its own mirror image of the pool, so the two colliders are exact mirrors (a thin band of skin fitted
  // per side came out 30% apart). Intentionally lopsided skin (point counts > 25% apart) is fitted per side.
  const twin = (n) => (/\.L$/.test(n) ? n.replace(/\.L$/, '.R') : /\.R$/.test(n) ? n.replace(/\.R$/, '.L') : null);
  const mir = (q) => [-q[0], q[1], q[2]], mirrored = (a, b) => len(sub(mir(a.head), b.head)) < 0.002 && len(sub(mir(a.tail), b.tail)) < 0.002;
  for (const [jL, bL] of bones.entries()) {
    if (!/\.L$/.test(bL.name)) continue;
    const jR = idx.get(twin(bL.name)), bR = bones[jR];
    if (jR == null || !mirrored(bL, bR) || rigid[jL] !== rigid[jR]) continue;
    const nL = pts[jL].length, nR = pts[jR].length;
    if (!nL || !nR || Math.abs(nL - nR) > 0.25 * Math.max(nL, nR)) continue;
    const pool = [...pts[jL], ...pts[jR].map(mir)];
    pts[jL] = pool; pts[jR] = pool.map(mir);
    rhoSum[jL] = rhoSum[jR] = rhoSum[jL] + rhoSum[jR]; // (density per point stays the pair's mean)
  }
  const stats = new Map();
  bones.forEach((b, j) => {
    if (b.control || !want(b.name)) return;
    const shapeForce = forced(b.name);
    if (shapeForce === 'none') return;
    const P = pts[j];
    if (P.length < 8) return;
    // bone frame: along the bone (or the points' main direction for a stubby bone)
    let d = sub(b.tail, b.head);
    d = len(d) > 1e-6 ? norm(d) : [0, 1, 0];
    const t = P.map((p) => dot(sub(p, b.head), d));
    // centre the axis on the points (a belly sits in front of the spine bone)
    const rad = P.map((p, i) => sub(sub(p, b.head), d.map((x) => x * t[i])));
    const off = [0, 1, 2].map((k) => rad.reduce((a, r) => a + r[k], 0) / rad.length);
    const rr = rad.map((r) => len(sub(r, off)));
    const t0 = pct(t, 0.02), t1 = pct(t, 0.98), span = t1 - t0;
    // cross-section shape: 2D PCA of the radial offsets
    const u0 = norm(Math.abs(d[1]) < 0.9 ? cross(d, [0, 1, 0]) : cross(d, [1, 0, 0])), w0 = cross(u0, d); // (u, d, w) right-handed: frameQuat needs a rotation, not a mirror
    let sxx = 0, syy = 0, sxy = 0;
    for (const r of rad) { const a = dot(sub(r, off), u0), c = dot(sub(r, off), w0); sxx += a * a; syy += c * c; sxy += a * c; }
    const th = 0.5 * Math.atan2(2 * sxy, sxx - syy), u = norm(add(u0.map((x) => x * Math.cos(th)), w0.map((x) => x * Math.sin(th)))), w = cross(u, d);
    const ea = P.map((p, i) => dot(sub(rad[i], off), u)), eb = P.map((p, i) => dot(sub(rad[i], off), w));
    const ha = (pct(ea, 0.98) - pct(ea, 0.02)) / 2, hb = (pct(eb, 0.98) - pct(eb, 0.02)) / 2;
    const flat = Math.max(ha, hb) / Math.max(1e-6, Math.min(ha, hb));
    const radius = pct(rr, 0.75) * cfg.inflate;
    stats.set(b.name, { b, j, P, d, off, t0, t1, span, u, w, ha, hb, flat, radius, shapeForce });
  });
  // shape kind: a .L/.R pair decides together (averaged measures), so a near-threshold thigh can't come out a capsule
  // on one side and a box on the other
  for (const st of stats.values()) {
    const { b, j, P, d, off, t0, t1, span, u, w, ha, hb, radius, shapeForce } = st;
    const o = stats.get(twin(b.name)), flat = o ? (st.flat + o.flat) / 2 : st.flat, stub = o ? (span / radius + o.span / o.radius) / 2 : span / radius;
    const kind = shapeForce || (rigid[j] ? 'box' : flat > 1.45 ? 'box' : stub < 2.2 ? 'sphere' : 'capsule');
    const centre = add(add(b.head, d.map((x) => x * (t0 + t1) / 2)), off);
    let shape, rot, vol;
    if (kind === 'box') {
      // no slivers: an organic box's sides are at least 30% of its longest (a thin band of skin still makes a usable body)
      const raw = [ha * 2, span, hb * 2], mx = Math.max(...raw), size = raw.map((x) => (rigid[j] ? Math.max(x, 0.002) : Math.max(x, mx * 0.3)) * cfg.inflate);
      // a box around a rounded body holds more than the body: organic boxes count ~60% of their volume for mass
      shape = { type: 'box', size: size.map(r4) }; rot = frameQuat(u, d, w); vol = size[0] * size[1] * size[2] * (rigid[j] ? 1 : 0.6);
    } else if (kind === 'sphere') {
      const c2 = [0, 1, 2].map((k) => P.reduce((a, p) => a + p[k], 0) / P.length);
      const r = pct(P.map((p) => len(sub(p, c2))), 0.8) * cfg.inflate;
      shape = { type: 'sphere', radius: r4(r) }; rot = [0, 0, 0, 1]; vol = (4 / 3) * Math.PI * r ** 3;
      bodies.push({ name: b.name, bone: b.name, shape, center: c2.map(r4), rotation: rot, mass: 0, volume: vol, axis: d, half: r, radius: r, rigid: !!rigid[j] });
      continue;
    } else {
      const mid = Math.max(0, span - 2 * radius);
      shape = { type: 'capsule', radius: r4(radius), height: r4(mid) }; rot = fromTo([0, 1, 0], d);
      vol = Math.PI * radius * radius * mid + (4 / 3) * Math.PI * radius ** 3;
    }
    bodies.push({ name: b.name, bone: b.name, shape, center: centre.map(r4), rotation: rot.map(r4), mass: 0, volume: vol, axis: d, rigid: !!rigid[j],
      half: kind === 'box' ? span / 2 : (shape.height || 0) / 2, radius: kind === 'box' ? Math.max(ha, hb) : radius });
  }
  // bodies too small to matter (a bone that drives a thin band of skin) merge into their parent: drop them, and the
  // joint search below hangs their children from the next body up
  const totalVol = bodies.reduce((a, b) => a + b.volume, 0), dropped = [];
  // (a .L/.R pair goes together, by its average, so a ragdoll never keeps a leg tip on one side only)
  const volOf = new Map(bodies.map((b) => [b.name, b.volume])), pairVol = (b) => { const t = volOf.get(twin(b.name)); return t != null ? (b.volume + t) / 2 : b.volume; };
  for (let i = bodies.length - 1; i >= 0; i--) if (!bodies[i].rigid && pairVol(bodies[i]) < totalVol * 0.0015 && !(cfg.bones || []).some((g) => pat(g).test(bodies[i].bone)) && !forced(bodies[i].bone)) dropped.push(bodies.splice(i, 1)[0].bone);
  // masses: fitted shapes overlap (and boxes overfill), so share the mesh's true volume out in proportion to them
  const fitVol = bodies.reduce((a, b) => a + b.volume, 0), kScale = fitVol > 0 && fleshVol > 0 ? fleshVol / fitVol : 1;
  for (const b of bodies) { const j = idx.get(b.bone); b.density = Math.round(pts[j].length ? rhoSum[j] / pts[j].length : 1000); b.mass = r4(b.volume * kScale * b.density); }
  // props (solids riding a skinned bone: helmet, axe, shield): one box per bone around all of its props, along their
  // principal axes; mass from the props' exact mesh volume (closed CSG output) at propDensity
  for (const [bone, list] of propsOf) {
    if (!want(bone)) continue;
    const P = []; let vol = 0, mass = 0;
    for (const p of list) {
      const X = p.positions, v = meshVolume(X, p.indices);
      let rho = 0; for (let i = 0; i < X.length / 3; i++) { P.push([X[i * 3], X[i * 3 + 1], X[i * 3 + 2]]); rho += cfg.propDensity ?? rhoOf(p, i); }
      vol += v; mass += v * (rho / Math.max(1, X.length / 3));
    }
    if (P.length < 4) continue;
    const { c, axes } = pca(P), x = norm(axes[0].v), z = norm(cross(x, axes[1].v)), y = cross(z, x);
    const ext = [x, y, z].map((a) => { let mn = Infinity, mx = -Infinity; for (const q of P) { const t = dot(sub(q, c), a); mn = Math.min(mn, t); mx = Math.max(mx, t); } return [mn, mx]; });
    const size = ext.map(([a, b]) => Math.max(b - a, 0.004) * cfg.inflate), mid = ext.map(([a, b]) => (a + b) / 2);
    const centre = add(c, add(add(x.map((v) => v * mid[0]), y.map((v) => v * mid[1])), z.map((v) => v * mid[2])));
    // OMI boxes are axis-aligned in their node, so the node turns to the props' (x, y, z) frame
    bodies.push({ name: `${bone}_props`, bone, props: list.map((p) => p.name), shape: { type: 'box', size: size.map(r4) }, center: centre.map(r4), rotation: frameQuat(x, y, z).map(r4),
      mass: r4(mass), density: Math.round(mass / Math.max(1e-12, vol)), volume: vol, axis: x, half: size[0] / 2, radius: Math.max(size[1], size[2]) / 2 });
  }
  // character controller: an upright capsule around everything; a wide, flat or long body (crab, serpent) gets a box
  let controller = null;
  if (cfg.controller && Number.isFinite(lo[0])) {
    const cx = (lo[0] + hi[0]) / 2, cz = (lo[2] + hi[2]) / 2, H = hi[1] - lo[1];
    const hr = [], xs = [], zs = [];
    for (const p of parts) for (let i = 0; i < p.positions.length / 3; i++) { const x = p.positions[i * 3], z = p.positions[i * 3 + 2]; hr.push(Math.hypot(x - cx, z - cz)); xs.push(x); zs.push(z); }
    const r = pct(hr, 0.8), centre = [r4(cx), r4((lo[1] + hi[1]) / 2), r4(cz)];
    if (r > H * 0.6) { // a capsule this wide would be a ball taller than the creature
      const x0 = pct(xs, 0.03), x1 = pct(xs, 0.97), z0 = pct(zs, 0.03), z1 = pct(zs, 0.97);
      controller = { shape: { type: 'box', size: [r4(x1 - x0), r4(H), r4(z1 - z0)] }, center: [r4((x0 + x1) / 2), centre[1], r4((z0 + z1) / 2)], height: r4(H) };
    } else controller = { shape: { type: 'capsule', radius: r4(r), height: r4(Math.max(0, H - 2 * r)) }, center: centre, height: r4(H) };
  }
  // ragdoll joints: each body hangs from its nearest ancestor body (props are fixed to their bone's body); limits from
  // set_joint or the bone's role
  const byBone = new Map(bodies.filter((b) => !b.props).map((b) => [b.bone, b])), bmap = new Map(bones.map((b) => [b.name, b]));
  const joints = [];
  for (const body of bodies) {
    let p = body.props ? body.bone : bmap.get(body.bone).parent;
    while (p && !byBone.has(p)) p = bmap.get(p)?.parent;
    if (!p) continue;
    if (body.props) { joints.push({ parent: p, child: body.name, type: 'fixed', anchor: body.center }); continue; }
    const bone = bmap.get(body.bone), jt = bone.joint;
    const rom = romFor(bone) || { bend: 45, twist: 30 };
    joints.push({ parent: p, child: body.name, anchor: bone.head.map(r4), axis: body.axis.map(r4),
      ...jointLimits(bone, jt, rom) });
  }
  // pairs that overlap at rest and aren't parent/child: a ragdoll must ignore them or it explodes on the first frame
  const seg = (b) => [sub(b.center, b.axis.map((x) => x * b.half)), add(b.center, b.axis.map((x) => x * b.half))];
  const segDist = (a0, a1, b0, b1) => { // closest distance between two segments
    const d1 = sub(a1, a0), d2 = sub(b1, b0), r = sub(a0, b0), A = dot(d1, d1), E = dot(d2, d2), F = dot(d2, r);
    let s, t;
    if (A < 1e-12 && E < 1e-12) return len(r);
    if (A < 1e-12) { s = 0; t = Math.max(0, Math.min(1, F / E)); }
    else { const C = dot(d1, r); if (E < 1e-12) { t = 0; s = Math.max(0, Math.min(1, -C / A)); } else { const B = dot(d1, d2), den = A * E - B * B; s = den > 1e-12 ? Math.max(0, Math.min(1, (B * F - C * E) / den)) : 0; t = (B * s + F) / E; if (t < 0) { t = 0; s = Math.max(0, Math.min(1, -C / A)); } else if (t > 1) { t = 1; s = Math.max(0, Math.min(1, (B - C) / A)); } } }
    return len(sub(add(a0, d1.map((x) => x * s)), add(b0, d2.map((x) => x * t))));
  };
  const adjacent = new Set(joints.map((j) => `${j.parent}|${j.child}`));
  const ignorePairs = [];
  for (let i = 0; i < bodies.length; i++) for (let k = i + 1; k < bodies.length; k++) {
    const A = bodies[i], Bb = bodies[k];
    if (adjacent.has(`${A.name}|${Bb.name}`) || adjacent.has(`${Bb.name}|${A.name}`)) continue;
    const [a0, a1] = seg(A), [b0, b1] = seg(Bb);
    if (segDist(a0, a1, b0, b1) < (A.radius + Bb.radius) * 0.95) ignorePairs.push([A.name, Bb.name]);
  }
  const totalMass = bodies.reduce((a, b) => a + b.mass, 0);
  return {
    format: cfg.format, bodies: bodies.map(({ volume, axis, half, radius, rigid: _r, ...b }) => b), controller, joints, ignorePairs,
    totalMass: r4(totalMass), density: cfg.density ?? 'per material', ...(dropped.length ? { merged: dropped.reverse() } : {}),
  };
}

// ---------------------------------------------------------------- GLB patch: the physics extensions
// The core writer can't emit unknown extensions, so the GLB's JSON chunk is patched after writing. Collider nodes are
// found by name (collider_<bone>, collider_controller).
export function patchPhysics(glb, fit) {
  const buf = Buffer.from(glb), jsonLen = buf.readUInt32LE(12), json = JSON.parse(buf.toString('utf8', 20, 20 + jsonLen).replace(/\s+$/, ''));
  const rest = buf.subarray(20 + jsonLen);
  const shapes = [], omi = fit.format === 'omi' || fit.format === 'both', khr = fit.format === 'khr' || fit.format === 'both';
  const shapeDef = (s) => (s.type === 'capsule' ? { type: 'capsule', capsule: { radiusTop: s.radius, radiusBottom: s.radius, height: s.height } } : s.type === 'sphere' ? { type: 'sphere', sphere: { radius: s.radius } } : { type: 'box', box: { size: s.size } });
  const entries = [...fit.bodies.map((b) => ({ node: `collider_${b.name}`, shape: b.shape, mass: b.mass })), ...(fit.controller ? [{ node: 'collider_controller', shape: fit.controller.shape, controller: true }] : [])];
  for (const e of entries) {
    const ni = json.nodes.findIndex((n) => n.name === e.node);
    if (ni < 0) continue;
    const si = shapes.push(shapeDef(e.shape)) - 1, n = json.nodes[ni];
    n.extensions ||= {};
    if (omi) n.extensions.OMI_physics_body = { motion: { type: 'kinematic', ...(e.mass ? { mass: e.mass } : {}) }, collider: { shape: si } };
    if (khr) n.extensions.KHR_physics_rigid_bodies = { motion: { isKinematic: true, ...(e.mass ? { mass: e.mass } : {}) }, collider: { geometry: { shape: si } } };
  }
  json.extensions ||= {};
  if (omi) json.extensions.OMI_physics_shape = { shapes };
  if (khr) json.extensions.KHR_implicit_shapes = { shapes };
  json.extensionsUsed = [...new Set([...(json.extensionsUsed || []), ...(omi ? ['OMI_physics_shape', 'OMI_physics_body'] : []), ...(khr ? ['KHR_implicit_shapes', 'KHR_physics_rigid_bodies'] : [])])];
  let js = Buffer.from(JSON.stringify(json), 'utf8');
  if (js.length % 4) js = Buffer.concat([js, Buffer.alloc(4 - (js.length % 4), 0x20)]);
  const head = Buffer.alloc(20);
  head.write('glTF', 0, 'ascii'); head.writeUInt32LE(2, 4); head.writeUInt32LE(20 + js.length + rest.length, 8);
  head.writeUInt32LE(js.length, 12); head.write('JSON', 16, 'ascii');
  return new Uint8Array(Buffer.concat([head, js, rest]));
}

// ---------------------------------------------------------------- sidecar <doc>.colliders.json
// Everything an engine needs to build hitboxes or a ragdoll, including what glTF has no settled place for yet
// (joint limits, ignore pairs). Engine-neutral: world positions at the bind pose + the GLB node each body rides.
export function sidecar(doc, fit) {
  return {
    format: 'rig-forge-colliders/1', doc,
    conventions: 'metres, +Y up, model faces +Z. center/rotation [x,y,z,w] = world bind pose (also the node transform under its bone in the GLB). capsule.height = distance between the cap centres along local +Y (total = height + 2*radius); box.size = full extents along local x,y,z. node = GLB node name (three.js GLTFLoader drops "." from names: collider_upperArmL).',
    totalMass: fit.totalMass, density: fit.density,
    bodies: fit.bodies.map((b) => ({ node: `collider_${b.name}`, ...b })),
    controller: fit.controller ? { node: 'collider_controller', ...fit.controller } : null,
    joints: fit.joints,
    ignorePairs: fit.ignorePairs,
    ...(fit.merged ? { merged: fit.merged, mergedNote: 'bones with too little skin for a body of their own; their children hang from the next body up' } : {}),
  };
}
