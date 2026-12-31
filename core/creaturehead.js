// add_creature_head: a finished animal or monster head on any bone, one op. A mouth that opens is the hardest part of a
// creature to get right (a cut through the snout, a jaw that turns inside the cheeks, a dark throat, teeth that sit in the
// lip, eyelids that really cover the eye), and every one was typed out by hand again. Skull and snout as flesh, the mouth
// cut and lined, a jaw of its own on a hinge at the back of the lip line, tongue, teeth, eyes with a clean round pupil that
// can look about, two lids that meet, nose, ears, horns, brows, and the sockets a game needs (mouth, head_top).
// add_head is the human face; this is for everything with a muzzle.
// Modelled in the head's own frame (x to its left, y up, z the way it looks), then placed; every point is kept relative to
// the head bone, so a later move_joint carries it. (No import of ops.js: ops imports this file.)
import { add, sub, scale, dot, cross, norm, lerp, closestName, quatMul, quatFromEuler, quatRotate } from './math.js';
import { quatToEuler } from './rig.js';
import { makeField, prepShape } from './sdf.js';
import { realHead, REAL_HEADS, REAL_HORNS } from './realhead.js';

const r5 = (x) => Math.round(x * 1e5) / 1e5, RAD = Math.PI / 180, S = Math.sin, C = Math.cos, TAU = Math.PI * 2;
const DIR = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1], '-x': [-1, 0, 0], '-y': [0, -1, 0], '-z': [0, 0, -1] };
const flip = (v) => [-v[0], v[1], v[2]];

// skull: radii; snout: w h half width / height, l how far past the skull, y / lip heights, tilt of the lip line, jaw depth,
// tip narrowing, hinge = how far forward the jaw turns (share of the skull). Units: a head about 0.4 long; scaled to size.
export const CREATURE_HEADS = {
  dragon: { skull: [0.15, 0.135, 0.145], snout: {}, eye: { yaw: 42, pitch: 24, r: 0.043, slit: 0.62 }, teeth: 'fangs', horns: 'back', ears: 'none', brow: true, nose: 'nostrils' },
  lizard: { skull: [0.125, 0.105, 0.13], snout: { w: 0.088, h: 0.05, l: 0.12, y: -0.025, lip: -0.02, jaw: 0.04, tilt: 5 }, eye: { yaw: 58, pitch: 26, r: 0.038, slit: 0.4 }, teeth: 'none', horns: 'none', ears: 'none', brow: false, nose: 'nostrils' },
  crocodile: { skull: [0.128, 0.095, 0.13], snout: { w: 0.09, h: 0.045, l: 0.3, y: -0.02, lip: -0.022, jaw: 0.045, tilt: 3, tip: 0.85, hinge: 0.2 }, eye: { yaw: 45, pitch: 48, r: 0.034, slit: 0.35 }, teeth: 'row', horns: 'none', ears: 'none', brow: false, nose: 'nostrils' },
  trex: { skull: [0.125, 0.13, 0.17], snout: { w: 0.095, h: 0.088, l: 0.16, y: -0.02, lip: -0.05, jaw: 0.055, tilt: 5, tip: 0.8, hinge: 0.15 }, eye: { yaw: 58, pitch: 33, r: 0.03, slit: 0.4 }, teeth: 'row', horns: 'none', ears: 'none', brow: true, nose: 'nostrils' },
  dog: { skull: [0.135, 0.13, 0.135], snout: { w: 0.068, h: 0.056, l: 0.115, y: -0.045, lip: -0.024, jaw: 0.034, tip: 0.82, round: 0.034 }, eye: { yaw: 33, pitch: 20, r: 0.033, slit: 0.95 }, teeth: 'fangs', horns: 'none', ears: 'floppy', brow: true, nose: 'pad' },
  cat: { skull: [0.15, 0.13, 0.13], snout: { w: 0.062, h: 0.046, l: 0.032, y: -0.045, lip: -0.02, jaw: 0.032, tilt: 6, round: 0.03 }, eye: { yaw: 32, pitch: 12, r: 0.043, slit: 0.45 }, teeth: 'fangs', horns: 'none', ears: 'pointed', brow: false, nose: 'pad' },
  bear: { skull: [0.16, 0.145, 0.15], snout: { w: 0.08, h: 0.066, l: 0.08, y: -0.045, lip: -0.028, jaw: 0.042 }, eye: { yaw: 30, pitch: 20, r: 0.026, slit: 0.95 }, teeth: 'fangs', horns: 'none', ears: 'round', brow: false, nose: 'pad' },
  frog: { skull: [0.165, 0.095, 0.13], snout: { w: 0.145, h: 0.055, l: 0.05, y: -0.015, lip: -0.012, jaw: 0.045, tilt: 4, tip: 0.75, hinge: 0.1 }, eye: { yaw: 42, pitch: 52, r: 0.05, slit: 0.95, out: 0.012 }, teeth: 'none', horns: 'none', ears: 'none', brow: false, nose: 'nostrils' },
  horse: { skull: [0.105, 0.125, 0.13], snout: { w: 0.066, h: 0.07, l: 0.24, y: -0.045, lip: -0.034, jaw: 0.045, tilt: 9, tip: 0.94, hinge: 0.45 }, eye: { yaw: 62, pitch: 22, r: 0.03, slit: 0.95 }, teeth: 'none', horns: 'none', ears: 'pointed', brow: false, nose: 'nostrils' },
};
const TEETH = ['none', 'fangs', 'row'], EARS = ['none', 'pointed', 'floppy', 'round'], HORNS = ['none', 'back', 'curled', 'nubs', 'nose'];
export const LID_SHUT = [118, 62]; // (degrees of lid and lidlow that meet across the eye)

// (the cartoon's own defaults: style 'real' has a set per kind)
const PLAIN = { color: '#7fae6a', mouth: '#5a1f2a', tongue: '#ef7f86', iris: '#f2b63c', nose: '#2a2226', horn: '#e8dcc0', toothColor: '#fffaf0', material: 'skin', gape: 70 }, REAL_ONLY = ['frills', 'beard', 'hornSize', 'mix', 'spikes', 'whiskers', 'eyes', 'irisLook', 'neckRadius', 'seed'];
function creatureHead(state, p0, run, parseColor) {
  if (p0.style === 'real') { for (const k of ['ears', 'nose']) if (p0[k] != null && p0[k] !== 'none') throw new Error(`add_creature_head.${k}: only for style 'cartoon'`); return realHead(state, p0, run, parseColor); }
  const p = { ...PLAIN, ...p0 }; if (!CREATURE_HEADS[p.kind]) throw new Error(`add_creature_head: '${p.kind}' is a kind of style:'real' (add style:'real'); the cartoon style has ${Object.keys(CREATURE_HEADS).join(', ')}`);
  for (const [k, L, r] of [['horns', HORNS, REAL_HORNS], ['teeth', TEETH, ['needles']], ['pupil', ['round', 'slit'], ['bar', 'none']]]) if (p[k] != null && !L.includes(p[k])) throw new Error(`add_creature_head.${k}: '${p[k]}' is for style:'real'; the cartoon style has ${L.join(', ')}`);
  for (const k of REAL_ONLY) if (p[k] != null) throw new Error(`add_creature_head.${k}: only for style:'real'`);
  const pre = p.as ? `${p.as}_` : '', nm = (n) => pre + n, by = new Map(state.bones.map((b) => [b.name, b])), K0 = CREATURE_HEADS[p.kind], notes = [];
  const need = (n) => { if (!by.has(n)) { const h = closestName(n, [...by.keys()]); throw new Error(`add_creature_head: no bone '${n}'${h ? `; did you mean '${h}'?` : ''}`); } return by.get(n); };
  if (p.as && !/^[A-Za-z][\w-]*$/.test(p.as)) throw new Error(`add_creature_head.as: '${p.as}': letters, digits, _ and - only`);
  // ---- where: an existing head bone, or a new one on `parent`
  const have = p.bone != null ? need(p.bone) : !p.parent && by.has(nm('head')) ? by.get(nm('head')) : null;
  if (!have && !p.parent) throw new Error(`add_creature_head: give bone (a head bone that is there) or parent (the neck bone the new head goes on)${state.bones.length ? ` - bones: ${state.bones.slice(0, 20).map((b) => b.name).join(', ')}` : ''}`);
  const head = have ? have.name : nm('head'), par = p.parent ? need(p.parent) : null;
  if (!have && by.has(head)) throw new Error(`add_creature_head: there is already a bone '${head}': pass as:'h2' for another head (h2_head, h2_jaw...)`);
  const V3 = (v, what) => { const d = typeof v === 'string' ? DIR[v] : v; if (!d) throw new Error(`add_creature_head.${what}: [x,y,z] or x|y|z|-x|-y|-z`); return norm(d); };
  const Z = V3(p.front ?? 'z', 'front'), up0 = Math.abs(Z[1]) > 0.98 ? [0, 0, Z[1] > 0 ? -1 : 1] : [0, 1, 0], X = norm(cross(up0, Z)), Y = cross(Z, X);
  // the frame as a rotation (columns X Y Z)
  const QF = (() => { const [a, b, c] = [X, Y, Z], t = a[0] + b[1] + c[2]; let q; if (t > 0) { const s = Math.sqrt(t + 1) * 2; q = [(b[2] - c[1]) / s, (c[0] - a[2]) / s, (a[1] - b[0]) / s, s / 4]; } else if (a[0] > b[1] && a[0] > c[2]) { const s = Math.sqrt(1 + a[0] - b[1] - c[2]) * 2; q = [s / 4, (b[0] + a[1]) / s, (c[0] + a[2]) / s, (b[2] - c[1]) / s]; } else if (b[1] > c[2]) { const s = Math.sqrt(1 + b[1] - a[0] - c[2]) * 2; q = [(b[0] + a[1]) / s, s / 4, (c[1] + b[2]) / s, (c[0] - a[2]) / s]; } else { const s = Math.sqrt(1 + c[2] - a[0] - b[1]) * 2; q = [(c[0] + a[2]) / s, (c[1] + b[2]) / s, s / 4, (a[1] - b[0]) / s]; } return q; })();
  const straight = Math.abs(QF[3]) > 1 - 1e-9;

  // ---- sizes
  const Sn = { w: 0.098, h: 0.07, l: 0.1, y: -0.035, lip: -0.03, tilt: 7, jaw: 0.055, tip: 0.8, round: 0.045, hinge: 0.5, ...K0.snout }, r0 = K0.skull.map((v, i) => v * (p.skull?.[i] ?? 1));
  for (const [k, v] of Object.entries(p.snout || {})) { const f = { length: 'l', width: 'w', height: 'h', jaw: 'jaw' }[k]; if (!f || !(v > 0)) throw new Error("add_creature_head.snout: {length, width, height, jaw}, each a multiplier above 0 (1 = as the kind has it)"); Sn[f] *= v; if (f === 'h' || f === 'w') Sn.round = Math.min(Sn.round, 0.8 * Math.min(Sn.w, Sn.h)); }
  Sn.round = Math.min(Sn.round, 0.85 * Math.min(Sn.w, Sn.h) * Math.min(1, Sn.tip));
  const long = r0[2] * 2 + Sn.l, boneL = have ? Math.hypot(...sub(have.tail, have.head)) : 0;
  const size = p.size ?? (boneL ? boneL * 1.5 : 0.3); if (!(size > 0)) throw new Error('add_creature_head.size: metres, back of the skull to the tip of the snout');
  const s = size / long, r = scale(r0, s); for (const k of ['w', 'h', 'l', 'y', 'lip', 'jaw', 'round']) Sn[k] *= s;
  const point = (q) => (Array.isArray(q) ? q : (() => { const base = typeof q === 'object' ? q.at : q, m = /^(.+)\.(head|tail|mid)$|^(.+)@(-?[\d.]+)$/.exec(base), b = need(m ? m[1] || m[3] : base), t = m ? (m[2] ? { head: 0, tail: 1, mid: 0.5 }[m[2]] : +m[4]) : 0.5; return add(lerp(b.head, b.tail, t), q.offset || [0, 0, 0]); })());
  const ctr = p.at != null ? point(p.at) : have ? add(have.head, add(scale(Y, r[1] * 0.45), scale(Z, r[2] * 0.45))) : add(par.tail, add(scale(Y, r[1] * 0.45), scale(Z, r[2] * 0.45)));
  const W = (q) => add(ctr, add(add(scale(X, q[0]), scale(Y, q[1])), scale(Z, q[2]))), dirW = (d) => add(add(scale(X, d[0]), scale(Y, d[1])), scale(Z, d[2]));
  if (!have) run(state, { op: 'add_bone', name: head, parent: par.name, role: 'head', head: W([0, -r[1] * 0.75, -r[2] * 0.55]).map(r5), tail: W([0, 0, r[2] * 0.6]).map(r5) });
  const hb = state.bones.find((b) => b.name === head).head, at = (q) => ({ at: `${head}.head`, offset: sub(W(q), hb).map(r5) });
  const euler = (e) => { const q = quatMul(QF, quatFromEuler(e || [0, 0, 0])); return quatToEuler(q).map((v) => Math.round(v * 1000) / 1000); };

  // ---- clear what it replaces: a starter head, or an earlier add_creature_head here
  const jaw = nm('jaw'), before = state.shapes.length + state.solids.length, mineB = new Set([head, jaw, ...['eye', 'lid', 'lidlow', 'ear'].flatMap((n) => [nm(`${n}.L`), nm(`${n}.R`)])]);
  if (have) {
    const starter = /^(flesh:)?(head|jaw|muzzle|snout|beak|nose|eye|pupil|ear|brow|cheek|chin|skull)([._]|$)/i;
    // (its brows, inner ears and muzzle patch are paint: they name no bone, so they go by where they are)
    const near = (x) => { try { const c = x.center ?? x.from; return Math.hypot(...sub(point(c), ctr)) < 1.4 * size; } catch { return false; } }, face = /^(flesh:)?(patch_)?(head|jaw|muzzle|snout|beak|nose|nostril|mouth|lips?|eye|pupil|ear|ear_inner|brow|lash|cheek|chin|skull|face)([._]|$)/i;
    state.shapes = state.shapes.filter((x) => !(x.mode === 'paint' && !x.creatureHead && (mineB.has(x.bone) || (x.bone == null && !x.bones?.length)) && face.test(String(x.id)) && near(x)));
    state.shapes = state.shapes.filter((x) => !(mineB.has(x.bone) && (starter.test(String(x.id)) || x.creatureHead)) && !(x.creatureHead === head));
    state.solids = state.solids.filter((x) => !(x.creatureHead === head));
  }
  const clash = ['skull', 'jaw_flesh'].map(nm).find((g) => state.shapes.some((x) => (x.group || 'body') === g)); if (clash) throw new Error(`add_creature_head: there is already flesh in group '${clash}': pass as:'h2' for another head, or remove that first`);

  // ---- flesh, in the head's frame first (the field finds the skin for teeth, eyes and nose)
  const col = { head: p.color, snout: p.snoutColor ?? p.color, jaw: p.jawColor ?? p.snoutColor ?? p.color, mouth: p.mouth, tongue: p.tongue, iris: p.iris, lid: p.lid ?? p.color, horn: p.horn, nose: p.nose, teeth: p.toothColor };
  for (const c of Object.values(col)) if (c != null) parseColor(c);
  const shade = (c, k) => { const v = parseColor(c); return `#${v.slice(0, 3).map((x) => Math.round(Math.max(0, Math.min(1, x * k)) * 255).toString(16).padStart(2, '0')).join('')}`; };
  const skullG = nm('skull'), jawG = nm('jaw_flesh'), local = []; let field = null, made = 0;
  const flesh = (q, g = skullG, bone = head) => {
    const { id, ...f } = q;
    if (g === skullG && f.mode !== 'paint') { local.push(prepShape(structuredClone({ mode: 'add', ...f }))); field = null; }
    const o = { op: 'add_shape', id: nm(id), group: g, ...f };
    for (const k of ['center', 'from', 'to']) if (o[k]) o[k] = at(o[k]);
    if (o.front) o.front = dirW(o.front).map(r5);
    if (o.rotation || (!straight && ['box', 'ellipsoid'].includes(o.kind))) o.rotation = euler(o.rotation);
    if (f.mode !== 'paint') Object.assign(o, { bone, rigid: true, material: p.material }); else delete o.material;
    run(state, o); state.shapes.at(-1).creatureHead = head; made++;
  };
  const F = (q) => (field ||= makeField(local))(q);
  const skin = (a, d, far = 1.2 * s) => { // the outside of the head from a, looking along d
    d = norm(d); const dt = 0.008 * s; let t = far; for (; t > 0; t -= dt) if (F(add(a, scale(d, t))) < 0) break;
    let lo = Math.max(0, t), hi = t + dt; for (let i = 0; i < 14; i++) { const m = (lo + hi) / 2; if (F(add(a, scale(d, m))) < 0) lo = m; else hi = m; }
    const q = add(a, scale(d, lo)), e = 0.004 * s; return { p: q, n: norm([0, 1, 2].map((i) => { const x = [...q], y = [...q]; x[i] += e; y[i] -= e; return F(x) - F(y); })) };
  };
  const both = (q) => { flesh({ ...q, id: `${q.id}.L` }); flesh({ ...q, id: `${q.id}.R`, center: flip(q.center) }); };
  const solid = (q) => { const o = { op: 'add_solid', ...q, name: nm(q.name), bone: q.bone || head }; for (const k of ['center', 'from', 'to']) if (o[k]) o[k] = at(o[k]); if (o.points) o.points = o.points.map(at); if (o.front) o.front = dirW(o.front).map(r5); run(state, o); state.solids.at(-1).creatureHead = head; made++; };
  const pair = (q) => { for (const k of [1, -1]) { const m = (v) => (k > 0 ? v : flip(v)), sd = k > 0 ? '.L' : '.R'; solid({ ...q, name: q.name + sd, ...(q.bone ? { bone: q.bone + sd } : {}), points: q.points.map(m), ...(q.front ? { front: m(q.front) } : {}) }); } };
  const egg = (c, k, n = 12) => { const P = [add(c, [0, k[1], 0]), add(c, [0, -k[1], 0])], h = n / 2; for (let i = 1; i < h; i++) { const t = (i / h) * Math.PI; for (let j = 0; j < n; j++) { const a = ((j + (i % 2) / 2) / n) * TAU; P.push(add(c, [C(a) * S(t) * k[0], C(t) * k[1], S(a) * S(t) * k[2]])); } } return P; };
  const bone = (name, parent, a, b, extra = {}) => { const o = state.bones.find((x) => x.name === name); if (o) { o.head = W(a).map(r5); o.tail = W(b).map(r5); return; } run(state, { op: 'add_bone', name, parent, head: W(a).map(r5), tail: W(b).map(r5), deform: false, ...extra }); };

  flesh({ id: 'skull', kind: 'ellipsoid', center: [0, 0, 0], radii: r.map(r5), color: col.head, blend: r5(0.045 * s) });
  const Jz = r[2] * Sn.hinge, lip = Sn.y + Sn.lip, tipZ = r[2] + Sn.l, tan = Math.tan(Sn.tilt * RAD), hinge = [0, lip + tan * (tipZ - Jz), Jz], y0 = Sn.y, wide = Math.max(r[0], Sn.w) * 2.4, L = (tipZ - Jz) / C(Sn.tilt * RAD), hh = Math.max(Sn.jaw * 2.2, r[1]);
  const D = (v) => add(hinge, quatRotate(quatFromEuler([Sn.tilt, 0, 0]), v)); // (along the lip line: z from the hinge to the tip)
  flesh({ id: 'snout', kind: 'loft', from: [0, y0, -r[2] * 0.1], to: [0, y0, tipZ], sections: [[0, Sn.w * 1.08, Sn.h * 1.05], [0.55, Sn.w, Sn.h], [1, Sn.w * Sn.tip, Sn.h * Sn.tip]].map((q) => q.map(r5)), front: [0, 1, 0], rounding: r5(Sn.round), color: col.snout, blend: r5(0.045 * s) });
  const noseAt = [Sn.w * 0.42, y0 + 0.01 * s, tipZ - 0.03 * s];
  if (K0.nose === 'nostrils' && p.nostrils !== false) both({ id: 'nostril', kind: 'sphere', center: add(skin(noseAt, [0.1, 1, 0.55], 0.3 * s).p, [0, -0.008 * s, -0.004 * s]), radius: r5(0.021 * s), color: col.snout, blend: r5(0.014 * s) });
  const ears = p.ears ?? K0.ears, horns = p.horns ?? K0.horns, teeth = p.teeth ?? K0.teeth;
  if (ears === 'round') { const e = skin([0, 0, -r[2] * 0.1], [0.72, 0.75, 0]).p; both({ id: 'ear', kind: 'ellipsoid', center: add(e, [0.012 * s, 0.018 * s, 0]), radii: [0.048 * s, 0.05 * s, 0.02 * s].map(r5), color: col.head, blend: r5(0.012 * s) }); both({ id: 'ear_in', kind: 'ellipsoid', mode: 'paint', center: add(e, [0.014 * s, 0.022 * s, 0.022 * s]), radii: [0.03 * s, 0.032 * s, 0.014 * s].map(r5), color: shade(col.head, 0.6), blend: r5(0.004 * s) }); }

  const cheek = r[0] * Math.sqrt(Math.max(0.1, 1 - Sn.hinge ** 2 - (lip / r[1]) ** 2)); // (half the width of the head at the corner of the mouth)
  // the mouth: a cut under the lip line, lined dark; a jaw that fills it again
  flesh({ id: 'mouth_cut', kind: 'box', mode: 'subtract', center: D([0, -hh / 2, L / 2 + 0.1 * s]), size: [wide, hh, L + 0.2 * s].map(r5), rotation: [Sn.tilt, 0, 0], blend: r5(0.004 * s) });
  const line = (id, c, sz, g) => flesh({ id, kind: 'box', mode: 'paint', center: c, size: sz.map(r5), rotation: [Sn.tilt, 0, 0], color: col.mouth, blend: r5(0.004 * s) }, g);
  line('palate', D([0, 0, L / 2 + 0.01 * s]), [wide, 0.008 * s, L + 0.02 * s], skullG); line('throat', D([0, -hh / 2, 0.005 * s]), [cheek * 1.5, hh * 0.9, 0.012 * s], skullG);
  bone(jaw, head, hinge, D([0, 0, L]), { role: 'jaw' });
  run(state, { op: 'set_joint', bone: jaw, type: 'hinge', axis: X.map(r5), min: -4, max: p.gape, kind: 'mouth' });
  flesh({ id: 'jaw_form', kind: 'loft', from: D([0, 0, -0.02 * s]), to: D([0, 0, L - 0.012 * s]), sections: [[0, Sn.w * 1.12, Sn.jaw * 1.05], [0.3, Sn.w * 1.02, Sn.jaw * 1.03], [0.6, Sn.w * 0.93, Sn.jaw], [1, Sn.w * Sn.tip * 0.92, Sn.jaw * 0.8]].map((q) => q.map(r5)), front: [0, 1, 0], rounding: r5(Math.min(Sn.round, Sn.jaw * 0.6)), color: col.jaw, blend: r5(0.01 * s) }, jawG, jaw);
  // (the jaw takes the skull's own underside in front of the hinge, so the closed mouth has no gap at the cheek)
  flesh({ id: 'jaw_cheek', kind: 'ellipsoid', center: [0, 0, 0], radii: r.map((v) => r5(v * 0.985)), color: col.jaw, blend: r5(0.02 * s) }, jawG, jaw);
  flesh({ id: 'jaw_back', kind: 'box', mode: 'subtract', center: D([0, 0, -r[2] * 1.5 - 0.02 * s]), size: [wide, r[1] * 6, r[2] * 3].map(r5), rotation: [Sn.tilt, 0, 0], blend: r5(0.006 * s) }, jawG, jaw);
  flesh({ id: 'jaw_cut', kind: 'box', mode: 'subtract', center: D([0, r[1] * 1.5 - 0.001 * s, L / 2]), size: [wide, r[1] * 3, L + 0.3 * s].map(r5), rotation: [Sn.tilt, 0, 0], blend: r5(0.004 * s) }, jawG, jaw);
  line('jaw_floor', D([0, 0, L / 2]), [wide, 0.008 * s, L + 0.1 * s], jawG);
  if (p.tongue !== null) solid({ name: 'tongue', smooth: true, bone: jaw, kind: 'tube', points: [D([0, -0.004 * s, 0.03 * s]), D([0, 0.004 * s, L * 0.42]), D([0, 0, L * 0.84])], radii: [[Sn.w * 0.5, 0.012 * s], [Sn.w * 0.55, 0.017 * s], [Sn.w * 0.25, 0.008 * s]], front: [0, 1, 0], sides: 10, rings: 4, color: col.tongue, material: 'skin' });
  // teeth sit in the lip: found on the skin just above the cut (upper) or beside the jaw (lower)
  const lipAt = (q) => skin(D([0, 0.012 * s, L * q]), [1, 0, 0], 0.4 * s).p, fang = (name, a, h, k, dir) => pair({ name, kind: 'tube', points: [add(a, [-k * 0.8, -dir * 0.008 * s, 0]), add(a, [-k * 0.35, dir * h * 0.45, 0.002 * s]), add(a, [-k * 0.6, dir * h, 0])], radii: [k, k * 0.8, 0].map(r5), color: col.teeth, sides: 6, rings: 1, material: 'gloss' });
  const lower = (name, q, h, k) => { const w = Sn.w * (q < 0.6 ? 1.02 - 0.15 * q : 0.93 - (0.93 - Sn.tip * 0.92) * ((q - 0.6) / 0.4)) * 0.84, a = D([w, -0.006 * s, L * q]); for (const m of [1, -1]) solid({ name: `${name}${m > 0 ? '.L' : '.R'}`, bone: jaw, kind: 'tube', points: [a, add(a, [0, h * 0.55, 0]), add(a, [0, h, 0])].map((v) => (m > 0 ? v : flip(v))), radii: [k, k * 0.75, 0].map(r5), color: col.teeth, sides: 6, rings: 1, material: 'gloss' }); };
  if (teeth === 'fangs') { fang('fang', lipAt(0.84), 0.034 * s, 0.0105 * s, -1); lower('fang_low', 0.76, 0.024 * s, 0.009 * s); }
  if (teeth === 'row') { const n = Math.max(4, Math.min(9, Math.round(L / (0.036 * s)))); for (let i = 0; i < n; i++) { const q = 0.3 + (0.66 * i) / (n - 1), k = (i % 3 === 1 ? 1.25 : 0.85) * s; fang(`tooth${i}`, lipAt(q), 0.03 * k, 0.009 * k, -1); if (i < n - 1) lower(`tooth_low${i}`, q + 0.33 / (n - 1), 0.022 * k, 0.0085 * k); } }
  // nose
  if (K0.nose === 'pad') { const q = skin([0, y0 + Sn.h * 0.35 * Sn.tip, tipZ - 0.03 * s], [0, 0.35, 1], 0.3 * s); solid({ name: 'nose', smooth: true, kind: 'hull', points: egg(add(q.p, scale(q.n, -0.004 * s)), [Sn.w * 0.36, Sn.h * 0.26, 0.018 * s]), color: col.nose, material: 'gloss' }); }
  else if (p.nostrils !== false) { const q = skin([Sn.w * 0.42, y0 + 0.01 * s, tipZ - 0.024 * s], [0.1, 0.8, 0.8], 0.3 * s), c = add(q.p, scale(q.n, -0.006 * s)); pair({ name: 'nose_hole', smooth: true, kind: 'hull', points: egg(c, [0.0115 * s, 0.0115 * s, 0.0115 * s], 8), color: shade(col.snout, 0.42), material: 'matte' }); }

  // ---- eyes: the ball turns to look, two half shells wait inside the skull and meet across it
  const E = { ...K0.eye }, er = E.r * s * 1.15 * p.eyeSize, dirOf = [S(E.yaw * RAD) * C(E.pitch * RAD) * r[0], S(E.pitch * RAD) * r[1], C(E.yaw * RAD) * C(E.pitch * RAD) * r[2]], es = skin([0, 0, 0], dirOf), slit = p.pupil === 'round' ? 0.95 : p.pupil === 'slit' ? 0.4 : E.slit;
  const flat = Math.hypot(es.n[0], es.n[2]) || 1, n = es.n[1] > 0.42 ? norm([(es.n[0] / flat) * 0.9 , 0.42, (es.n[2] / flat) * 0.9 + 0.25]) : es.n; // (eyes on top of a flat skull still look ahead, not at the sky)
  const u = norm(cross([0, 1, 0], n)), v = cross(n, u), ec = add(es.p, scale(es.n, -er * 0.6 + (E.out || 0) * s)), B = (x, y, z) => add(ec, add(add(scale(u, x * er * 0.92), scale(v, y * er)), scale(n, z * er)));
  const ball = []; ball.push(B(0, 1, 0), B(0, -1, 0)); for (let i = 1; i < 9; i++) { const t = (i / 9) * Math.PI; for (let j = 0; j < 18; j++) { const a = ((j + (i % 2) / 2) / 18) * TAU; if (S(a) > -0.3) ball.push(B(C(a) * S(t), C(t), S(a) * S(t))); } }
  const capP = (half, up, k) => { const P = [], ca = C(up * RAD), sa = S(up * RAD); for (const e of [0, 0.36, 0.7, 1]) for (let j = 0; j < (e ? 20 : 1); j++) { const a = (j / 20) * TAU, t = half * e * RAD, x = S(t) * C(a) * slit, y = S(t) * S(a), z = Math.sqrt(Math.max(0, 1 - x * x - y * y)); P.push(B(x * k, (y * ca + z * sa) * k, (z * ca - y * sa) * k)); } return P; };
  const glint = (x, y, k) => { const z = Math.sqrt(Math.max(0, 1 - x * x - y * y)) * 1.012, d = norm([x, y, z * 0.9]), P = []; for (let i = 0; i < 10; i++) { const a = (i / 10) * TAU; P.push(B(x + C(a) * k, y + S(a) * k, z - ((C(a) * d[0] + S(a) * d[1]) * k) / d[2] + 0.012)); } P.push(B(x + d[0] * 0.03, y + d[1] * 0.03, z + 0.03), B(x * 0.8, y * 0.8, z * 0.8)); return P; };
  const R = 1.09, half = [B(0, 0, -R)]; for (const e of [0, 22, 45, 68]) for (let j = 0; j < 18; j++) { const a = (j / 18) * TAU, ce = C(e * RAD) * R; half.push(B(C(a) * ce, S(a) * ce, -S(e * RAD) * R)); }
  const rim = (dir) => Array.from({ length: 9 }, (_, i) => { const a = (i / 8) * Math.PI; return B(C(a) * R * 1.01, dir * S(a) * R * 1.01, 0); });
  const lash = shade(col.lid, 0.42), lids = p.lids !== false;
  for (const k of [1, -1]) {
    const m = (q) => (k > 0 ? q : flip(q)), sd = k > 0 ? '.L' : '.R', eb = nm(`eye${sd}`), ps = (P) => P.map(m);
    bone(eb, head, m(ec), m(add(ec, scale(n, er))));
    solid({ name: `iris${sd}`, smooth: true, bone: eb, kind: 'hull', points: ps(ball), color: col.iris, material: 'gloss' });
    solid({ name: `pupil${sd}`, smooth: true, bone: eb, kind: 'hull', points: ps(capP(p.pupil === 'round' || E.slit > 0.8 ? 40 : 54, 12, 1.018)), color: '#0d0b10', material: 'gloss' });
    // (both lights sit on the same side of both eyes, as one lamp makes them)
    const hs = k > 0 ? 1 : -1; solid({ name: `glint${sd}`, smooth: true, bone: eb, kind: 'hull', points: ps(glint(0.3 * hs, 0.4, 0.22)), color: '#ffffff', material: 'gloss' });
    (state.overlaps ||= []).push({ a: eb, b: head, aBone: true, bBone: true, why: 'the eyeball turns in its socket' });
    if (lids) for (const [b, dir] of [['lid', 1], ['lidlow', -1]]) {
      const lb = nm(`${b}${sd}`), ax = scale(m(u), dir * k); // (positive = shut, on all four)
      bone(lb, head, m(ec), m(add(ec, scale(u, er)))); run(state, { op: 'set_joint', bone: lb, type: 'hinge', axis: dirW(ax).map(r5), min: 0, max: 118, kind: 'lid' });
      solid({ name: `${b}_skin${sd}`, smooth: true, bone: lb, kind: 'hull', points: ps(half), color: col.lid, material: p.material });
      solid({ name: `${b}_lash${sd}`, bone: lb, kind: 'tube', points: ps(rim(dir)), radii: [0.4, 0.8, 1, 1, 1, 1, 1, 0.8, 0.4].map((w) => r5(w * er * 0.115)), sides: 5, rings: 1, color: lash, material: 'matte' });
    }
  }
  if (p.brows ?? K0.brow) { const c = add(es.p, scale(v, er * 1.25)), q = (t) => add(add(add(c, scale(u, t * 0.03 * s)), scale(v, (t * 0.014 - 0.012 * t * t) * s)), scale(n, (-0.002 - 0.012 * t * t) * s)); pair({ name: 'brow', smooth: true, kind: 'tube', points: [-1, 0, 1].map(q), radii: [0.0055 * s, 0.0135 * s, 0.006 * s].map(r5), color: shade(col.head, 0.7), sides: 6, rings: 3, material: p.material }); }

  // ---- ears that turn, horns
  if (ears === 'pointed' || ears === 'floppy') {
    const e = skin([0, 0, -r[2] * 0.15], ears === 'pointed' ? [0.6, 0.85, 0] : [0.92, 0.55, 0]), a = add(e.p, scale(e.n, -0.018 * s)), P = ears === 'pointed' ? [a, add(a, [0.03 * s, 0.075 * s, -0.004 * s]), add(a, [0.045 * s, 0.15 * s, 0.004 * s])] : [a, add(a, [0.036 * s, 0.008 * s, 0.004 * s]), add(a, [0.052 * s, -0.06 * s, 0.014 * s]), add(a, [0.036 * s, -0.14 * s, 0.024 * s])];
    for (const k of [1, -1]) { const m = (q) => (k > 0 ? q : flip(q)), sd = k > 0 ? '.L' : '.R'; bone(nm(`ear${sd}`), head, m(P[0]), m(P.at(-1)), { role: 'ear' }); }
    const pointed = ears === 'pointed', out = pointed ? [0.25, 0, 1] : [1, 0.5, 0.1], thin = 0.014 * s;
    pair({ name: 'ear_flap', smooth: true, bone: nm('ear'), kind: 'tube', points: P, radii: (pointed ? [[0.05 * s, thin * 1.4], [0.036 * s, thin], 0] : [[0.03 * s, thin], [0.046 * s, thin], [0.054 * s, thin], [0.026 * s, thin * 0.7]]), front: out, sides: 10, rings: 3, color: pointed ? col.head : shade(col.head, 0.8), material: p.material });
    if (pointed) pair({ name: 'ear_in', smooth: true, bone: nm('ear'), kind: 'tube', points: [lerp(P[0], P[1], 0.45), P[1], lerp(P[1], P[2], 0.7)].map((q) => add(q, [0.002 * s, 0, 0.0095 * s])), radii: [[0.03 * s, thin * 0.5], [0.021 * s, thin * 0.5], 0], front: out, sides: 8, rings: 2, color: shade(col.head, 0.55), material: 'skin' });
    for (const sd of ['.L', '.R']) (state.overlaps ||= []).push({ a: nm(`ear${sd}`), b: head, aBone: true, bBone: true, why: 'the root of the ear turns in the head' });
  }
  const horn = (name, P, k, one = false) => { const q = { name, smooth: true, kind: 'tube', points: P, radii: P.map((_, i) => (i === P.length - 1 ? 0 : r5(k * (1 - (0.55 * i) / (P.length - 1))))), sides: 8, rings: 3, color: col.horn, material: 'gloss' }; if (one) solid(q); else pair(q); };
  if (horns !== 'none') {
    const a = horns === 'nose' ? skin([0, y0, tipZ - 0.07 * s], [0, 1, 0]).p : skin([0, 0, -r[2] * 0.15], [0.55, 0.9, 0]).p, q = (x, y, z) => add(a, [x * s, y * s, z * s]);
    if (horns === 'back') horn('horn', [q(-0.004, -0.015, 0.006), q(0.016, 0.045, -0.035), q(0.03, 0.08, -0.1), q(0.036, 0.085, -0.17)], 0.024 * s);
    if (horns === 'curled') horn('horn', [q(-0.004, -0.015, 0), q(0.03, 0.045, -0.03), q(0.085, 0.045, -0.075), q(0.12, -0.02, -0.075), q(0.125, -0.065, -0.02), q(0.13, -0.055, 0.035)], 0.03 * s);
    if (horns === 'nubs') horn('horn', [q(-0.003, -0.015, 0), q(0.008, 0.03, 0), q(0.012, 0.055, 0.004)], 0.02 * s);
    if (horns === 'nose') horn('horn', [q(0, -0.02, 0), q(0, 0.05, 0.008), q(0, 0.12, -0.02)], 0.03 * s, true);
  }
  run(state, { op: 'add_socket', name: nm('mouth'), bone: head, at: at(D([0, 0, L + 0.012 * s])), up: Y.map(r5), forward: Z.map(r5) });
  run(state, { op: 'add_socket', name: nm('head_top'), bone: head, at: at(skin([0, 0, 0], [0, 1, -0.1]).p), up: Y.map(r5), forward: Z.map(r5) });
  // (the lower lid waits inside the skull and shows only a sliver over the eye: not a part that a clip moves for nothing)
  if (lids) state.settings.internalParts = [...new Set([...(state.settings.internalParts || []), nm('lidlow_skin.*')])];
  const det = p.detail ?? 0.0105 * s; state.settings.groupDetail = { ...(state.settings.groupDetail || {}), [skullG]: r5(det), [jawG]: r5(det * 0.8) };
  if (state.settings.groupTris?.[skullG] == null) { state.settings.groupTris = { ...(state.settings.groupTris || {}), [skullG]: 2000, [jawG]: 900 }; state.settings.maxTris += 2900; } // (on top: the rest of the body keeps its share)
  if (Math.abs(Z[0]) > 1e-6 || Math.abs(ctr[0]) > 1e-4) for (const b of state.bones) if (/^(eye|lid|lidlow|ear)\.[LR]$/.test(b.name.slice(pre.length)) && b.name.startsWith(pre)) b.turned = true; // (a pair about the head, not about x = 0)
  if (before && have) { const gone = before + made - state.shapes.length - state.solids.length; if (gone > 0) notes.push(`${gone} parts of the head that was there were replaced`); }
  return { head, jaw, size: r5(size), bones: [head, jaw, nm('eye.L'), nm('eye.R'), ...(lids ? ['lid.L', 'lid.R', 'lidlow.L', 'lidlow.R'].map(nm) : []), ...(ears === 'pointed' || ears === 'floppy' ? [nm('ear.L'), nm('ear.R')] : [])], groups: [skullG, jawG], sockets: [nm('mouth'), nm('head_top')],
    keys: { open_mouth: { [jaw]: [[0, 0], [0.25, Math.min(38, p.gape)], [0.8, 0]] }, ...(lids ? { blink: Object.fromEntries([['lid.L', 118], ['lid.R', 118], ['lidlow.L', 62], ['lidlow.R', 62]].map(([b, a]) => [nm(b), [[0, 0], [0.07, a], [0.16, 0]]])), sleepy: `${nm('lid.L')} and .R at 70` } : {}), look: `${nm('eye.L')} and .R [up/down, left/right, 0], up to 15 degrees` }, ...(notes.length ? { notes } : {}) };
}

export const makeCreatureHeadOps = (run, parseColor) => ({
  add_creature_head: {
    group: 'heads',
    summary: "A finished animal or monster head on any neck, in one op: skull and snout, a mouth that opens (jaw on a hinge, dark throat, tongue, teeth), eyes that look about, eyelids that shut, nose, ears that turn, horns, brows, and the sockets mouth and head_top. kind: dragon, lizard, crocodile, trex, dog, cat, bear, frog, horse; restyle it with the options, edit_shape and edit_solid. Give parent (the neck bone; makes bone 'head') or bone (a head bone that is there: a template's starter head is replaced). as:'h2' adds a second head. The reply has the bone names and ready keys for a clip (open_mouth, blink). A human face is add_head; a bird is add_part bird. For a hero creature style:'real' has other kinds, made like an animal's skull with scales, gums, seated teeth and a real iris: short and deep (dragon, brute, beaked, maned, armoured, finned) or long (wyvern, crocodile, lizard, trex, viper, celestial, abyss), and mix goes between two.",
    params: {
      kind: { type: 'enum', enum: [...new Set([...Object.keys(CREATURE_HEADS), ...Object.keys(REAL_HEADS)])], default: 'dragon', desc: `The build to start from. Cartoon: ${Object.keys(CREATURE_HEADS).join(', ')}. Real: ${Object.keys(REAL_HEADS).join(', ')}.` },
      style: { type: 'enum', enum: ['cartoon', 'real'], default: 'cartoon', desc: "'real' = built like an animal's skull: bone round the eye, cheekbone and jaw muscle, lips round the whole mouth, gums with a row of uneven teeth set in them, palate, tongue on bones, an iris with fibres and thick lids, ringed horns, a skin of scales (add_skin, made for you). Heavier (about 25,000 triangles): one hero creature. Needs settings textures:'bake' to show the skin and eyes." },
      mix: { type: 'object', desc: "Real: {kind:'crocodile', amount: 0.4}: this head 40% of the way to another real kind, every measurement. The quickest way to a head nobody has seen." },
      parent: { type: 'string', desc: 'The neck bone a NEW head bone goes on.' },
      bone: { type: 'string', desc: "Or the head bone that is there (default 'head', when the doc has one and parent is not given)." },
      as: { type: 'string', desc: "Goes in front of every name, for a second head: 'h2' makes h2_head, h2_jaw, h2_eye.L." },
      at: { type: 'point', desc: 'The middle of the skull (default: just past the end of the neck, or on the head bone).' },
      size: { type: 'number', desc: 'Metres from the back of the skull to the tip of the snout (default 0.3, or 1.5 x the head bone).' },
      front: { type: 'dir', desc: 'The way it looks (default +Z): [0.5, 0, 1] turns a second head outwards, [0, -0.3, 1] looks down.' },
      color: { type: 'color', desc: "The coat (cartoon #7fae6a; real: the kind's own)." },
      snoutColor: { type: 'color', desc: 'Snout (default: the coat).' }, jawColor: { type: 'color', desc: 'Lower jaw (default: the snout).' },
      mouth: { type: 'color', desc: 'Inside of the mouth.' }, tongue: { type: 'color', desc: 'Tongue (null = none).' },
      iris: { type: 'color', desc: 'Eye colour (cartoon #f2b63c).' }, lid: { type: 'color', desc: 'Eyelids (default: the coat).' },
      nose: { type: 'color', desc: 'Nose pad (dog, cat, bear).' }, horn: { type: 'color', desc: 'Horns (cartoon #e8dcc0; real: darkens to the tip).' }, toothColor: { type: 'color', desc: 'Teeth.' },
      material: { type: 'string', desc: "Material of the coat (cartoon: skin; or scaly, fur, an add_material). Real: the add_skin the doc has, or one it makes ('hide')." },
      skull: { type: 'vec3', desc: 'Skull width, height, depth multipliers, e.g. [1.2, 1, 1].' },
      snout: { type: 'object', desc: 'Multipliers {length, width, height, jaw}, e.g. {length: 1.5}.' },
      eyeSize: { type: 'number', default: 1, desc: 'Eye size multiplier (1.3 = cute).' },
      pupil: { type: 'enum', enum: ['round', 'slit', 'bar', 'none'], desc: "Default: the kind's own. (bar, none: real)" },
      lids: { type: 'bool', default: true, desc: 'Eyelids (false saves 4 bones and 8 parts).' },
      teeth: { type: 'enum', enum: [...TEETH, 'needles'], desc: 'none, fangs (two above, two below) or a row all along. Real: none, or needles (long and thin); else as the kind has them.' },
      ears: { type: 'enum', enum: EARS, desc: "none, pointed, floppy (both on bones ear.L / ear.R) or round." },
      horns: { type: 'enum', enum: [...new Set([...HORNS, ...REAL_HORNS])], desc: 'none, back, curled, nubs or nose (one, on the snout). Real: none, back, crown (three pairs), ram, antlers, long, brow, scale (viper), nose.' },
      brows: { type: 'bool', desc: 'Brow ridges over the eyes.' }, nostrils: { type: 'bool', desc: 'false = none.' },
      gape: { type: 'number', desc: 'How far the jaw may open, in degrees (cartoon 70, real 62, viper 95).' },
      hornSize: { type: 'number', desc: 'Real: horns this many times larger (1).' }, frills: { type: 'number', desc: 'Real: length of the pointed blades, mane, fan or sail of the kind (1; 0 = none, 1.5 = showy).' }, beard: { type: 'number', desc: 'Real: length of a beard of locks as a share of the head (0.45), on bones beard_1..3.' },
      spikes: { type: 'number', desc: 'Real: 0..1, thorns on cheek, brow and chin.' }, whiskers: { type: 'bool', desc: 'Real: two long feelers from the nose and two from the chin, on bones whisker_1..5, barbel_1..3 .L / .R.' },
      eyes: { type: 'enum', enum: ['own', 'open', 'none'], desc: "Real: none = skin grown over (a cave animal); open = give the blind kind (abyss) eyes." }, irisLook: { type: 'object', desc: 'Real: more for the iris paint: {inner, ring, white, open: 0..1, size, fibre}.' },
      neckRadius: { type: 'number', desc: 'Real: radius of the neck where the head joins it, in metres (default 0.105 x size): match your neck loft there.' }, seed: { type: 'number', desc: 'Real: another set of uneven teeth and iris fibres.' },
      detail: { type: 'number', desc: 'Voxel size of the skull in metres (default: from the size).' },
    },
    example: { op: 'add_creature_head', kind: 'dragon', parent: 'neck', size: 0.35, color: '#c8553d', horns: 'curled' },
    apply: (state, p) => creatureHead(state, p, run, parseColor),
  },
});
