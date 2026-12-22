// Puts a base written for the plain starter (new_skeleton body 1) on the richer one (body 2, core/starterbody.js).
// A generator keeps authoring against the plain shapes (chest radii, eye.L radius, flesh:hand.L colour...) and ends
// with rich(ops, options): the returned op list builds the same character, costume and clips, on the new body.
//
//   - the skeleton is unchanged, so costume, props and gestures stay where they were;
//   - torso, neck, limbs, hands and shoes keep their new shape and take the SIZE the base gave the plain one;
//   - colours and materials carry over (a hand's to its fingers, the head's to nose, chin and ears);
//   - a head the base reshaped (helmet, skull, muzzle face) keeps that shape and gets no human face.
//
// options: { helmet: true (the head is a shell: it and its trim stay one mesh with the body), drop: ['hair','brows','nose','mouth','ears','chin','eyes','iris'] (face parts the costume replaces),
//            face: false (no face parts at all), hair: colour, brow: colour, lips: colour, iris: colour,
//            eye: size factor, beads: true (keep the base's own bead / button eyes), grip: ['R'] (that hand closes round a pole), keep: ['flesh:upperLeg.L', ...] (plain
//            shapes to keep as they were), round: 0..1 (limbs towards even tubes: a padded suit) }
import { Forge } from '../../core/forge.js';

const r5 = (x) => Math.round(x * 1e5) / 1e5;
const clone = (x) => JSON.parse(JSON.stringify(x));
const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;
const LOOK = ['color', 'material', 'metal', 'rough', 'emissive', 'glow', 'displace', 'blend', 'fur', 'clearcoat'];
const LOCO = ['idle', 'walk', 'run', 'trot'];
const look = (s) => Object.fromEntries(LOOK.filter((k) => s[k] !== undefined).map((k) => [k, clone(s[k])]));
const side = (id) => id.replace(/\.L$/, '.R');

const shapesOf = (ops) => new Map(new Forge('tmp_rich', { ops }).state.shapes.map((s) => [s.id, s]));

// a mirrored edit's other side: names swap .L / .R, offsets and points flip in x
function flip(ref) {
  if (Array.isArray(ref)) return [-ref[0], ref[1], ref[2]];
  if (typeof ref === 'object' && ref) return { ...ref, ...(ref.at != null ? { at: flip(ref.at) } : {}), ...(ref.offset ? { offset: flip(ref.offset) } : {}) };
  return typeof ref === 'string' ? ref.replace(/\.([LR])(?=$|[.@])/, (_, d) => (d === 'L' ? '.R' : '.L')) : ref;
}

// Which of the base's ops are about the starter's own shapes (folded into the body) and which are costume.
function split(ops, plain) {
  const mine = new Set(plain.keys()), want = new Map(), gone = new Set(), rest = [];
  for (const op of ops.slice(1)) {
    const ids = op.id == null ? [] : op.mirror && /\.L$/.test(op.id) ? [op.id, side(op.id)] : [op.id];
    if ((op.op === 'edit_shape' || op.op === 'remove_shape') && ids.length && ids.every((i) => mine.has(i))) {
      for (const [n, id] of ids.entries()) {
        if (op.op === 'remove_shape') { gone.add(id); mine.delete(id); continue; }
        const set = clone(op.set || {});
        if (n) { for (const k of ['center', 'from', 'to']) if (set[k] !== undefined) set[k] = flip(set[k]); if (set.rotation) set.rotation = [set.rotation[0], -set.rotation[1], -set.rotation[2]]; }
        want.set(id, { ...(want.get(id) || {}), ...set });
      }
      continue;
    }
    if (op.op === 'add_shape') for (const id of ids) mine.delete(id);
    rest.push(op);
  }
  return { want, gone, rest };
}

export function rich(ops, o = {}) {
  const sk = ops[0];
  if (sk.op !== 'new_skeleton' || !sk.flesh || !['humanoid', 'quadruped'].includes(sk.template)) throw new Error('rich: the first op must be a humanoid / quadruped new_skeleton with flesh');
  if (sk.template === 'quadruped') return quadruped(ops, o);
  return humanoid(ops, o);
}

// a resized segment: rounded ends and at least the plain capsule's blend, or its joints show as cut tubes
function joint(sections, fine, plain) {
  const ends = [sections[0], sections[sections.length - 1]];
  return { rounding: r5(0.8 * Math.min(...ends.flatMap((q) => [q[1], q[2]]))), blend: r5(Math.max(fine.blend, plain.blend)) };
}

// ---------------------------------------------------------------- people
function humanoid(ops, o) {
  const sk = ops[0];
  // body 2 narrows the hips when none are given; a base keeps the joints it was built round
  const skel = { ...sk, params: { hipWidth: 1, ...(sk.params || {}) }, body: 2, clips: false };
  const plain = shapesOf([{ ...sk, params: skel.params }]), fine = shapesOf([skel]);
  const { want, gone, rest } = split(ops, plain);
  const fg = new Forge('tmp_rich_b', { ops: [{ ...sk, params: skel.params }] });
  const bone = (n) => fg.state.bones.find((b) => b.name === n);
  const head = [], tail = []; // ops before and after the costume
  const edit = (id, set) => head.push({ op: 'edit_shape', id, set });
  const remove = (id) => { if (fine.has(id)) { head.push({ op: 'remove_shape', id }); fine.delete(id); } };
  const add = (s) => head.push({ op: 'add_shape', ...s });
  const got = (id) => ({ ...plain.get(id), ...(want.get(id) || {}) });
  const keep = new Set((o.keep || []).flatMap((id) => (/\.L$/.test(id) ? [id, side(id)] : [id])));
  const restore = (id) => { // the plain shape as the base left it, in place of the new one
    remove(id);
    if (!gone.has(id)) { const s = Object.fromEntries(Object.entries(got(id)).filter(([, v]) => v != null)); add(s); }
  };
  const P = sk.params || {}, s = (P.height ?? 1.8) / 1.8, hs = (P.headSize ?? 1) * s, sw = P.shoulderWidth ?? 1;

  remove('belt');
  head.push({ op: 'settings', paintEdges: false }); // the costumes are blends and bands: sharpened edges came out saw-toothed

  // torso: one silhouette, scaled at each height to the width and depth the base gave chest, belly and pelvis
  const stations = ['pelvis', 'belly', 'chest'].map((id) => {
    const bn = bone({ pelvis: 'hips', belly: 'spine', chest: 'chest' }[id]), mid = (bn.head[1] + bn.tail[1]) / 2;
    const sh = fine.get(id), y0 = sh.from[1], y1 = sh.to[1];
    const at = (y, k) => { const t = Math.max(0, Math.min(1, (y - y0) / (y1 - y0))), j = Math.min(11, Math.floor(t * 12)), u = t * 12 - j; return sh.sections[j][k] * (1 - u) + sh.sections[j + 1][k] * u; };
    const have = !gone.has(id), r = have ? got(id).radii : null;
    return { id, mid, r, fx: r ? r[0] / at(mid, 1) : null, fz: r ? r[2] / at(mid, 2) : null };
  }).filter((q) => q.fx != null);
  const cap = (y, i) => { // the plain silhouette: each ellipsoid, the gaps between their middles filled
    let w = 0;
    for (const q of stations) { const d = (y - q.mid) / q.r[1]; if (Math.abs(d) < 1) w = Math.max(w, q.r[i] * Math.sqrt(1 - d * d)); }
    for (let k = 1; k < stations.length; k++) { const a = stations[k - 1], b = stations[k], u = (y - a.mid) / (b.mid - a.mid); if (u >= 0 && u <= 1) w = Math.max(w, 0.95 * (a.r[i] + (b.r[i] - a.r[i]) * u)); }
    const end = y < stations[0].mid ? stations[0] : stations[stations.length - 1];
    return Math.max(w, 0.55 * end.r[i]);
  };
  const factor = (y, k) => {
    if (!stations.length) return 1;
    const first = stations[0], last = stations[stations.length - 1];
    // past the outer pieces the size eases back half way, so shoulders and seat do not balloon
    if (y <= first.mid) return first[k] + (1 + (first[k] - 1) * 0.6 - first[k]) * Math.min(1, (first.mid - y) / (0.12 * s));
    if (y >= last.mid) return last[k] + (1 + (last[k] - 1) * 0.5 - last[k]) * Math.min(1, (y - last.mid) / (0.2 * s));
    for (let i = 1; i < stations.length; i++) if (y <= stations[i].mid) { const a = stations[i - 1], b = stations[i], u = (y - a.mid) / (b.mid - a.mid); return a[k] + (b[k] - a[k]) * u; }
    return 1;
  };
  for (const id of ['pelvis', 'belly', 'chest']) {
    if (gone.has(id)) { remove(id); continue; }
    if (keep.has(id)) { restore(id); continue; }
    const sh = fine.get(id), y0 = sh.from[1], y1 = sh.to[1];
    const sections = sh.sections.map(([t, rx, rz, n, ox = 0, oz = 0]) => { const y = y0 + (y1 - y0) * t; return [t, r5(Math.min(rx * factor(y, 'fx'), stations.length ? cap(y, 0) * 1.04 : Infinity)), r5(Math.min(rz * factor(y, 'fz'), stations.length ? cap(y, 2) * 1.06 : Infinity)), n, ox, 0]; });
    edit(id, { sections, ...look(want.get(id) || {}) });
    // a piece the base moved (a pot belly) keeps its bulge as a second shape
    const w = want.get(id) || {};
    if (w.center) add({ id: `paunch_${id}`, kind: 'ellipsoid', center: w.center, radii: w.radii || plain.get(id).radii, bone: sh.bone, color: got(id).color, material: got(id).material, blend: r5(0.05 * s), ...look(w) });
  }

  // neck and limbs: the new cross-sections, at the average thickness the base gave the capsule
  const even = o.round || 0;
  const thick = (rows) => mean(rows.map((q) => Math.sqrt(q[1] * q[2])));
  const sizeLoft = (id, f, cap) => {
    const sh = fine.get(id), m = thick(sh.sections);
    return sh.sections.map(([t, rx, rz, n, ox = 0, oz = 0]) => {
      const e = 1 + even * (m / Math.sqrt(rx * rz) - 1);
      const max = cap ? cap(Math.max(0, Math.min(1, t))) : Infinity;
      return [t, r5(Math.min(rx * f * e, max * 1.04)), r5(Math.min(rz * f * e, max * 1.1)), n, r5(ox * f), r5(oz * f)];
    });
  };
  const bySize = (id) => [].concat(got(id).radius);
  for (const sd of ['L', 'R']) {
    for (const b of ['upperArm', 'lowerArm', 'upperLeg', 'lowerLeg']) {
      const id = `flesh:${b}.${sd}`;
      if (gone.has(id)) { remove(id); continue; }
      if (keep.has(id)) { restore(id); continue; }
      const [r0, r1 = r0] = bySize(id);
      const sections = sizeLoft(id, mean(bySize(id)) / thick(fine.get(id).sections), (t) => r0 + (r1 - r0) * t);
      edit(id, { sections, ...joint(sections, fine.get(id), plain.get(id)), ...look(want.get(id) || {}) });
    }
    const sid = `flesh:shoulder.${sd}`;
    if (gone.has(sid)) remove(sid);
    else if (keep.has(sid)) restore(sid);
    else edit(sid, { radius: bySize(sid).length > 1 ? got(sid).radius.map((v) => r5(v * 1.08)) : r5(got(sid).radius * 1.08), ...look(want.get(sid) || {}) });

    // shoes: sized round the floor, so the soles stay flat on it
    for (const b of ['foot', 'toes']) {
      const id = `flesh:${b}.${sd}`;
      if (gone.has(id)) { remove(id); continue; }
      if (keep.has(id)) { restore(id); continue; }
      const f = mean(bySize(id)) / mean(fine.get(id).sections.map((q) => (q[1] + q[2]) / 2));
      edit(id, { sections: sizeLoft(id, f), ...look(want.get(id) || {}) });
    }

    // hands: palm, fingers and thumb swell together by the base's own chunkiness
    const hid = `flesh:hand.${sd}`, parts = [`finger1.${sd}`, `finger2.${sd}`, `finger3.${sd}`, `finger4.${sd}`, `thumb.${sd}`].filter((id) => fine.has(id));
    if (gone.has(hid)) { remove(hid); parts.forEach(remove); continue; }
    if (keep.has(hid)) { restore(hid); parts.forEach(remove); continue; }
    const f = mean(bySize(hid)) / mean([].concat(plain.get(hid).radius)) * 1.12;
    const paint = look(want.get(hid) || {});
    edit(hid, { sections: sizeLoft(hid, f), ...paint });
    const closed = (o.grip || []).includes(sd);
    for (const [i, id] of parts.entries()) {
      const sh = fine.get(id), z = (ref) => ({ ...ref, offset: [0, 0, r5(ref.offset[2] * Math.min(f, 1.75))] });
      const set = { radius: sh.radius.map((v) => r5(v * f)), from: z(sh.from), to: z(sh.to), ...paint };
      if (closed && !id.startsWith('thumb')) { // curled: the fingers fold in under the palm, round whatever is held
        const down = (sd === 'L' ? -1 : 1) * 0.02 * s * f;
        set.from = { at: `hand.${sd}@0.52`, offset: [0, 0, set.from.offset[2]] };
        set.to = { at: `hand.${sd}@0.4`, offset: [r5(down * 0.8), r5(-Math.abs(down)), set.from.offset[2]] };
        set.radius = sh.radius.map((v) => r5(v * f * 1.2));
      }
      edit(id, set);
    }
  }

  // tail: the same capsules
  for (const id of [...plain.keys()].filter((k) => /^flesh:tail_/.test(k))) restore(id);
  // wings are the base's own business
  for (const id of [...plain.keys()].filter((k) => /^wing:/.test(k))) if (gone.has(id)) remove(id);

  const neck = 'flesh:neck';
  if (gone.has(neck)) remove(neck);
  else if (keep.has(neck)) restore(neck);
  else edit(neck, { radius: bySize(neck).length > 1 ? clone(got(neck).radius) : got(neck).radius, ...look(want.get(neck) || {}) });

  // head and face
  const hw = want.get('head') || {};
  const reshaped = hw.radii !== undefined || hw.kind !== undefined || hw.size !== undefined;
  const drop = new Set(o.drop || []);
  if (o.face === false || gone.has('head') || (reshaped && o.face !== true)) for (const k of ['chin', 'nose', 'mouth', 'hair', 'ears', 'brows', ...(o.eyes ? [] : ['eyes'])]) drop.add(k);
  const skin = look(got('head'));
  // the head itself keeps the plain head's size, so hats, helmets and beards sit where they did
  if (gone.has('head')) remove('head');
  else {
    const h = got('head');
    const set = { radii: h.radii, center: h.center, ...look(hw), blend: hw.blend ?? r5(0.022 * hs) };
    if (hw.kind || o.helmet) restore('head'); else edit('head', set);
    if (hw.kind && !o.helmet) edit('head', { group: 'face' });
  }
  const drops = { chin: ['chin'], nose: ['nose'], mouth: ['mouth'], hair: ['hair'], ears: ['ear.L', 'ear.R'], brows: ['brow.L', 'brow.R'], eyes: ['eye.L', 'eye.R', 'iris.L', 'iris.R'], iris: ['iris.L', 'iris.R'] };
  for (const k of drop) (drops[k] || [k]).forEach(remove); // (or a shape id: 'eye.R' behind a patch)
  // a costume shape that takes a face part's id (its own nose, brows, hair) replaces it
  for (const op of rest) if (op.op === 'add_shape') for (const id of op.mirror ? [op.id, side(op.id)] : [op.id]) remove(id);
  const flesh = { color: skin.color, material: skin.material };
  for (const id of ['chin', 'nose', 'ear.L', 'ear.R']) if (fine.has(id)) edit(id, flesh);
  if (fine.has('hair') && o.hair) edit('hair', { color: o.hair });
  if (fine.has('mouth') && o.lips) edit('mouth', { color: o.lips });
  for (const [sd, m] of [['L', 1], ['R', -1]]) {
    const br = `brow.${sd}`, eye = `eye.${sd}`, iris = `iris.${sd}`;
    if (fine.has(br)) edit(br, { color: o.brow || o.hair || fine.get(br).color });
    const w = want.get(eye) || {};
    if (gone.has(eye)) { remove(eye); remove(iris); continue; }
    if (!fine.has(eye)) continue;
    if (o.beads || w.kind) { restore(eye); edit(eye, { group: 'eyes' }); remove(iris); continue; }
    const grow = o.eye ?? (w.radius ? Math.min(1.45, w.radius / plain.get(eye).radius) : 1.15);
    const c = fine.get(eye).center, r = r5(fine.get(eye).radius * grow);
    if (w.glow || w.emissive) { edit(eye, { radius: r, ...(w.center ? { center: w.center } : {}), ...look(w) }); remove(iris); continue; }
    // the eye's white stands a little proud of the plain-sized head
    const out = r5(c[2] + 0.0015 * hs);
    const at = w.center ? w.center : [c[0], c[1], out];
    edit(eye, { radius: r, center: at, ...(o.white ? { color: o.white } : {}) });
    if (fine.has(iris)) {
      const ir = r5(fine.get(iris).radius * grow);
      edit(iris, { radius: ir, center: w.center ? { at: w.center.at, offset: [w.center.offset?.[0] ?? 0, w.center.offset?.[1] ?? 0, r5((w.center.offset?.[2] ?? 0) + r * 1.05)] } : [r5(c[0]), c[1], r5(out + r * 1.04)], color: o.iris || w.color && w.color !== 'black' && w.color || fine.get(iris).color });
    }
  }

  // costume on the head belongs to the head's mesh (paint and cuts only work within a mesh)
  const costume = rest.map((op) => {
    const at = [op.center, op.from].map((r) => (typeof r === 'string' ? r : r?.at)).find((r) => typeof r === 'string') || '';
    if (!o.helmet && op.op === 'add_shape' && !op.group && !op.rigid && (op.bone === 'head' || (!op.bone && !op.bones && /^head[@.]/.test(at)))) return { ...op, group: 'face' };
    if (op.op === 'procedural_clip' && LOCO.includes(op.kind)) return { ...op, planted: true };
    return op;
  });
  const theirs = new Set(rest.filter((op) => op.op === 'add_shape').map((op) => op.group));
  const budgets = { ...(theirs.has('hair') ? { hair: 6000 } : {}), ...(theirs.has('eyes') ? { eyes: 2000 } : {}) };
  if (Object.keys(budgets).length) head.push({ op: 'settings', groupTris: budgets });
  return [skel, ...head, ...costume, ...tail];
}

// ---------------------------------------------------------------- four legs
// The torso, head, ears, eyes and tail are each animal's own design and stay; the legs and neck get the new shaped
// cross-sections, the muzzle stays on the head with a lower jaw of its own that opens, and the feet sit flat.
// o: { feet: 'hoof' | 'paw' | 'own', jaw: 'own' (the muzzle already is the lower jaw) | false, hoof: colour }
function quadruped(ops, o) {
  const sk = ops[0], skel = { ...sk, body: 2, clips: false };
  const plain = shapesOf([sk]), fine = shapesOf([skel]);
  const { want, gone, rest } = split(ops, plain);
  const head = [];
  const edit = (id, set) => head.push({ op: 'edit_shape', id, set });
  const remove = (id) => { if (fine.has(id)) { head.push({ op: 'remove_shape', id }); fine.delete(id); } };
  const add = (s) => head.push({ op: 'add_shape', ...s });
  const got = (id) => ({ ...plain.get(id), ...(want.get(id) || {}) });
  const clean = (s) => Object.fromEntries(Object.entries(s).filter(([, v]) => v != null));
  const restore = (id) => { remove(id); if (!gone.has(id)) add(clean(got(id))); };
  const keep = new Set((o.keep || []).flatMap((id) => (/\.L$/.test(id) ? [id, side(id)] : [id])));
  const H = sk.params?.height ?? 0.6;

  for (const id of [...fine.keys()]) if (/^(patch_|brow\.|ear_inner\.|paw\.|nose$)/.test(id)) remove(id);
  for (const id of ['rump', 'belly', 'chest', 'head']) restore(id);
  for (const id of [...plain.keys()].filter((k) => /^flesh:tail_|^ear\.|^wing:/.test(k))) restore(id);
  for (const id of ['eye.L', 'eye.R']) { restore(id); edit(id, { group: 'eyes' }); }

  const thick = (rows) => mean(rows.map((q) => Math.sqrt(q[1] * q[2])));
  const legs = ['upperArm', 'lowerArm', 'hand', 'upperLeg', 'lowerLeg', 'foot'];
  for (const sd of ['L', 'R']) {
    for (const b of [...legs.map((l) => `flesh:${l}.${sd}`)]) {
      if (gone.has(b)) { remove(b); continue; }
      if (keep.has(b)) { restore(b); continue; }
      const [r0, r1 = r0] = [].concat(got(b).radius), sh = fine.get(b), m = thick(sh.sections);
      // the base's own taper, in the new shape's front-to-back proportion
      const sections = sh.sections.map(([t, rx, rz, n, ox = 0, oz = 0]) => {
        const f = (r0 + (r1 - r0) * Math.max(0, Math.min(1, t))) / m;
        return [t, r5(rx * f * (0.75 + 0.25 * m / Math.sqrt(rx * rz))), r5(rz * f * (0.75 + 0.25 * m / Math.sqrt(rx * rz))), n, r5(ox * f), r5(oz * f)];
      });
      edit(b, { sections, ...joint(sections, sh, plain.get(b)), ...look(want.get(b) || {}) });
    }
    restore(`flesh:toes.${sd}`);
  }
  {
    const id = 'flesh:neck', [r0, r1 = r0] = [].concat(got(id).radius), sh = fine.get(id);
    const sections = sh.sections.map(([t, rx, rz, n, ox = 0, oz = 0]) => { const f = (r0 + (r1 - r0) * Math.max(0, Math.min(1, t))) / Math.sqrt(rx * rz); return [t, r5(rx * f), r5(rz * f), n, r5(ox * f), r5(oz * f)]; });
    edit(id, { sections, ...look(want.get(id) || {}) });
  }

  // muzzle and jaw
  const muzzle = clean(got('muzzle'));
  remove('jaw');
  remove('muzzle');
  const later = [];
  if (!gone.has('muzzle')) {
    if (o.jaw === 'own') add(muzzle);
    else {
      add({ ...muzzle, bone: 'head' });
      if (o.jaw !== false) {
        const bare = { color: muzzle.color, material: muzzle.material || 'fur', bone: 'jaw', blend: r5(0.006 * H) };
        let jaw;
        if (muzzle.radii) {
          const [rx, ry, rz] = muzzle.radii, c = muzzle.center, at = typeof c === 'string' ? { at: c, offset: [0, 0, 0] } : c;
          const p = (dy, dz) => ({ at: at.at, offset: [r5((at.offset?.[0] ?? 0)), r5((at.offset?.[1] ?? 0) + dy), r5((at.offset?.[2] ?? 0) + dz)] });
          jaw = { from: p(-ry * 0.62, -rz * 0.9), to: p(-ry * 0.72, rz * 0.35), radius: [r5(Math.min(rx * 0.6, ry * 0.55)), r5(Math.min(rx * 0.48, ry * 0.42))] };
        } else {
          const [r0, r1 = r0] = [].concat(muzzle.radius ?? 0.04 * H);
          jaw = { from: { at: 'jaw.head', offset: [0, r5(-r0 * 0.75), 0] }, to: { at: 'jaw.tail', offset: [0, r5(-r1 * 0.75), r5(-r1 * 0.3)] }, radius: [r5(r0 * 0.6), r5(r1 * 0.55)] };
        }
        add({ id: 'jaw', kind: 'capsule', ...jaw, ...bare });
      }
    }
  }

  // feet, flat on the floor
  if (o.feet === 'hoof') {
    const bones = new Forge('tmp_rich_q', { ops }).state.bones;
    for (const sd of ['L', 'R']) for (const b of ['hand', 'toes']) {
      const id = `flesh:${b}.${sd}`, toes = `flesh:toes.${sd}`;
      const bn = bones.find((x) => x.name === `${b}.${sd}`), src = got(b === 'hand' ? id : toes), r = mean([].concat(src.radius));
      const hz = b === 'hand' ? bn.tail[2] : (bn.head[2] + bn.tail[2]) / 2;
      later.push({ op: 'add_shape', id: `hoof_${b === 'hand' ? 'front' : 'hind'}.${sd}`, kind: 'cylinder', from: [r5(bn.tail[0]), 0, r5(hz)], to: [r5(bn.tail[0]), r5(r * 1.15), r5(hz - r * 0.1)], radius: r5(r * 1.1), rounding: r5(r * 0.3), bone: `${b}.${sd}`, color: o.hoof || src.color, material: 'leather', blend: r5(r * 0.3) });
    }
  }

  const costume = rest.map((op) => (op.op === 'procedural_clip' && LOCO.includes(op.kind) ? { ...op, planted: true } : op));
  return [skel, ...head, ...later, ...costume];
}
