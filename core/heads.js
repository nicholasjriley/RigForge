// Anatomical head + face. add_head builds, on a head bone, a skull with real proportions (eyes at half height, nose
// base a third up, mouth a fifth up), jaw, cheeks, a nose with wings and nostrils, eye sockets holding separate
// glossy eyeballs under lids with an almond opening, lips with a cupid's bow and a mouth line, ears, and painted
// brows, lashes, irises and rouge - in a fine-voxel group of its own, so a body mesh stays coarse. Every shape has
// an id (<name>:nose_tip, <name>:lid.L ...), so edit_shape and add_morph can restyle or animate the face.
// (No import of ops.js: ops imports this file.)
import { add, sub, scale, dot, cross, norm, len, closestName } from './math.js';

const r5 = (x) => Math.round(x * 1e5) / 1e5;
const AX = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1], '-x': [-1, 0, 0], '-y': [0, -1, 0], '-z': [0, 0, -1] };

// -> shapes for one head. bone: {name, head, tail}; o: options (see add_head params)
export function headShapes(bone, o) {
  const L = len(sub(bone.tail, bone.head)), up = norm(sub(bone.tail, bone.head));
  let fr = typeof o.front === 'string' ? AX[o.front] : o.front || [0, 0, 1];
  fr = norm(sub(fr, scale(up, dot(fr, up))));
  const side = cross(up, fr);
  const U = o.size || L * 1.06, drop = U - L; // chin sits a little below the head joint
  const nm = bone.name, g = o.group, eg = o.eyeGroup;
  // a point in head units: x to the character's left, y up from the chin, z forward (all x U)
  const P = (x, y, z) => ({ at: `${nm}@${r5((y * U - drop) / L)}`, offset: add(scale(side, x * U), scale(fr, z * U)).map(r5) });
  const R = (...v) => v.map((q) => r5(q * U));
  const out = [];
  const skin = { color: o.skin, material: o.material };
  const S = (id, s) => out.push({ id: `${nm}:${id}`, mode: 'add', group: g, bone: nm, ...skin, ...s });
  const both = (fn) => { fn(1, '.L'); fn(-1, '.R'); };
  const eye = o.eyeSize, lip = o.lipFullness, nose = o.noseSize, jaw = o.jaw, chk = o.cheeks;
  const ex = 0.142, ey = 0.5, ez = 0.31, er = 0.056 * eye; // eyeball centre and radius
  const mw = o.mouthWidth, sm = o.smile || 0, rise = Math.sin(sm * Math.PI / 180); // mouth ends turn up by `smile` degrees

  // ---- skull, face, jaw
  S('cranium', { kind: 'ellipsoid', center: P(0, 0.63, -0.03), radii: R(0.335, 0.37, 0.42), blend: r5(0.08 * U) });
  S('face', { kind: 'ellipsoid', center: P(0, 0.4, 0.1), radii: R(0.258 * jaw, 0.37, 0.285), blend: r5(0.07 * U) });
  S('chin', { kind: 'ellipsoid', center: P(0, 0.1, 0.255), radii: R(0.098 * jaw, 0.085 * o.chin, 0.09), blend: r5(0.06 * U) });
  both((s, n) => S(`jaw${n}`, { kind: 'sphere', center: P(0.184 * jaw * s, 0.222, 0.015), radius: r5(0.062 * U), blend: r5(0.09 * U) }));
  // cheekbones: the face is widest here, most of the way out to the skull's breadth
  both((s, n) => S(`zygo${n}`, { kind: 'ellipsoid', center: P(0.208 * s, 0.44, 0.115), radii: R(0.072 * chk, 0.06, 0.13), blend: r5(0.08 * U) }));
  both((s, n) => S(`cheek${n}`, { kind: 'ellipsoid', center: P(0.158 * s, 0.415, 0.232), radii: R(0.08 * chk, 0.075 * chk, 0.08), blend: r5(0.08 * U) }));
  S('muzzle', { kind: 'ellipsoid', center: P(0, 0.262, 0.295), radii: R(0.126, 0.085, 0.085), blend: r5(0.07 * U) });
  both((s, n) => S(`browbone${n}`, { kind: 'ellipsoid', center: P(0.14 * s, 0.585, 0.335), radii: R(0.1, 0.035, 0.05), blend: r5(0.05 * U) }));
  // ---- eye sockets (carved), then lids over where the eyeballs sit, then the almond opening
  both((s, n) => S(`socket${n}`, { kind: 'ellipsoid', center: P(ex * s, ey, ez + 0.092), radii: R(0.074 * eye, 0.04 * eye, 0.036), mode: 'subtract', blend: r5(0.04 * U) }));
  both((s, n) => S(`lid${n}`, { kind: 'sphere', center: P(ex * s, ey, ez), radius: r5((er + 0.0085) * U), blend: r5(0.022 * U) }));
  both((s, n) => S(`eyeslit${n}`, { kind: 'ellipsoid', center: P(ex * s, ey - 0.004, ez + er + 0.004), radii: R(0.057 * eye, 0.0215 * eye * o.eyeOpen, 0.04), rotation: [0, 0, r5(6 * s)], mode: 'subtract', blend: r5(0.004 * U) }));
  // ---- nose: bridge, tip, wings, nostrils
  S('nose_bridge', { kind: 'capsule', from: P(0, 0.565, 0.365), to: P(0, 0.4, 0.375 + 0.075 * nose), radius: R(0.024, 0.032 * nose), blend: r5(0.04 * U) });
  S('nose_tip', { kind: 'sphere', center: P(0, 0.378, 0.385 + 0.082 * nose), radius: r5(0.036 * nose * U), blend: r5(0.03 * U) });
  both((s, n) => S(`nose_wing${n}`, { kind: 'ellipsoid', center: P(0.04 * nose * s, 0.357, 0.385 + 0.04 * nose), radii: R(0.024 * nose, 0.022 * nose, 0.032 * nose), blend: r5(0.028 * U) }));
  both((s, n) => S(`nostril${n}`, { kind: 'ellipsoid', center: P(0.023 * nose * s, 0.338, 0.385 + 0.052 * nose), radii: R(0.012 * nose, 0.008 * nose, 0.018 * nose), mode: 'subtract', blend: r5(0.008 * U) }));
  // ---- mouth: lips with a cupid's bow, the line between them, soft corners
  const lipc = { color: o.lips, material: o.lipMaterial };
  // (a centre piece plus an end piece each side, turned back along the dental arch: a real mouth is ~0.2 U wide and
  // wraps the muzzle; one straight bar that wide would stand off the cheeks at the corners)
  S('lip_upper', { kind: 'ellipsoid', center: P(0, 0.258, 0.376), radii: R(0.05 * mw, 0.015 * lip, 0.03), blend: r5(0.014 * U), ...lipc });
  both((s, n) => S(`lip_bow${n}`, { kind: 'sphere', center: P(0.021 * s, 0.267, 0.39), radius: r5(0.0145 * lip * U), blend: r5(0.012 * U), ...lipc }));
  both((s, n) => S(`lip_upper_end${n}`, { kind: 'ellipsoid', center: P(0.062 * mw * s, 0.2555 + 0.05 * mw * rise, 0.36), radii: R(0.05 * mw, 0.0125 * lip, 0.024), rotation: [0, r5(24 * s), r5(sm * s)], blend: r5(0.014 * U), ...lipc }));
  S('lip_lower', { kind: 'ellipsoid', center: P(0, 0.226, 0.372), radii: R(0.045 * mw, 0.021 * lip, 0.03), blend: r5(0.014 * U), ...lipc });
  both((s, n) => S(`lip_lower_end${n}`, { kind: 'ellipsoid', center: P(0.055 * mw * s, 0.231 + 0.045 * mw * rise, 0.356), radii: R(0.045 * mw, 0.015 * lip, 0.024), rotation: [0, r5(24 * s), r5(sm * s)], blend: r5(0.014 * U), ...lipc }));
  S('mouth_line', { kind: 'ellipsoid', center: P(0, 0.244, 0.405), radii: R(0.05 * mw, 0.003, 0.03), mode: 'subtract', blend: r5(0.006 * U) });
  both((s, n) => S(`mouth_line_end${n}`, { kind: 'ellipsoid', center: P(0.064 * mw * s, 0.2445 + 0.052 * mw * rise, 0.385), radii: R(0.052 * mw, 0.003, 0.03), rotation: [0, r5(24 * s), r5(sm * s)], mode: 'subtract', blend: r5(0.006 * U) }));
  S('philtrum', { kind: 'capsule', from: P(0, 0.322, 0.41), to: P(0, 0.284, 0.405), radius: r5(0.007 * U), mode: 'subtract', blend: r5(0.012 * U) });
  // ---- ears
  if (o.ears) both((s, n) => {
    S(`ear${n}`, { kind: 'ellipsoid', center: P(0.335 * s, 0.47, -0.045), radii: R(0.02, 0.078, 0.046), rotation: [-12, r5(-18 * s), 0], blend: r5(0.012 * U) });
    S(`ear_bowl${n}`, { kind: 'ellipsoid', center: P(0.352 * s, 0.475, -0.035), radii: R(0.012, 0.048, 0.024), rotation: [-12, r5(-18 * s), 0], mode: 'subtract', blend: r5(0.008 * U) });
  });
  // ---- neck (so the join hides under the jaw)
  if (o.neck) S('neck', { kind: 'capsule', from: o.neck.from, to: P(0, 0.2, -0.08), radius: [r5(0.205 * U * o.neck.width), r5(0.175 * U * o.neck.width)], blend: r5(0.05 * U), bone: o.neck.bone });
  // ---- paint: brows, lashes, lid shadow, rouge
  const paint = (id, s) => out.push({ id: `${nm}:${id}`, mode: 'paint', group: g, ...s });
  if (o.brows) both((s, n) => paint(`brow${n}`, { kind: 'ellipsoid', center: P(0.152 * s, 0.592, 0.36), radii: R(0.078, 0.0085 * o.browWeight, 0.05), rotation: [0, 0, r5(5 * s)], color: o.brows, blend: r5(0.004 * U) }));
  if (o.lashes) both((s, n) => paint(`lash${n}`, { kind: 'ellipsoid', center: P(ex * s, ey + 0.021 * eye * o.eyeOpen, ez + er + 0.004), radii: R(0.064 * eye, 0.0075, 0.03), rotation: [0, 0, r5(6 * s)], color: o.lashes, blend: r5(0.003 * U) }));
  if (o.shadow) both((s, n) => paint(`shadow${n}`, { kind: 'ellipsoid', center: P(ex * s, ey + 0.035, ez + er), radii: R(0.07 * eye, 0.022, 0.035), color: o.shadow, blend: r5(0.02 * U) }));
  if (o.rouge) both((s, n) => paint(`rouge${n}`, { kind: 'sphere', center: P(0.185 * s, 0.375, 0.285), radius: r5(0.055 * U), color: o.rouge, blend: r5(0.08 * U) }));
  // ---- eyeballs (their own glossy group): white, iris, pupil, a catch light
  const E = (id, s) => out.push({ id: `${nm}:${id}`, group: eg, bone: nm, ...s });
  both((s, n) => {
    E(`eyeball${n}`, { kind: 'sphere', mode: 'add', center: P(ex * s, ey, ez), radius: r5(er * U), color: '#f4f1ea', material: 'gloss' });
    E(`iris${n}`, { kind: 'sphere', mode: 'paint', center: P(ex * s + o.gaze[0] * 0.02, ey + o.gaze[1] * 0.02, ez + er), radius: r5(0.027 * eye * U), color: o.iris, blend: r5(0.003 * U) });
    E(`pupil${n}`, { kind: 'sphere', mode: 'paint', center: P(ex * s + o.gaze[0] * 0.02, ey + o.gaze[1] * 0.02, ez + er + 0.004), radius: r5(0.0115 * eye * U), color: '#0c0908', blend: r5(0.002 * U) });
    E(`glint${n}`, { kind: 'sphere', mode: 'paint', center: P(ex * s + o.gaze[0] * 0.02 + 0.011, ey + o.gaze[1] * 0.02 + 0.011, ez + er + 0.004), radius: r5(0.0048 * U), color: '#ffffff', blend: r5(0.0015 * U) });
  });
  return { shapes: out, size: U };
}

export const HEAD_OPS = {
  add_head: {
    group: 'heads',
    summary: 'A complete anatomical head on a head bone: skull, jaw, cheeks, nose with wings and nostrils, carved eye sockets with glossy eyeballs under lids, lips with a cupid\'s bow, ears, and painted brows / lashes / irises / rouge, in fine-detail groups of their own (the face needs ~2 mm voxels; the body does not). Shapes are <name>:nose_tip, <name>:lid.L, <name>:lip_upper...: restyle them with edit_shape, animate with add_morph. Replaces a starter head.',
    params: {
      name: { type: 'string', default: 'head', desc: 'The head bone.' },
      size: { type: 'number', desc: 'Head height, chin to crown, in metres (default 1.06 x the bone; an adult ~0.22).' },
      front: { type: 'dir', desc: 'Which way the face looks (default +Z).' },
      skin: { type: 'color', default: 'skin', desc: 'Skin colour.' },
      material: { type: 'string', default: 'skin', desc: 'Skin material.' },
      lips: { type: 'color', default: '#b5525a', desc: 'Lip colour.' },
      lipMaterial: { type: 'string', default: 'skin', desc: 'Lip material (gloss for lipstick).' },
      iris: { type: 'color', default: '#5b4632', desc: 'Iris colour.' },
      brows: { type: 'color', default: '#3b2a20', desc: 'Eyebrow colour (null = none).' },
      lashes: { type: 'color', default: '#1c1412', desc: 'Lash line colour (null = none).' },
      shadow: { type: 'color', desc: 'Eyelid shadow colour (makeup).' },
      rouge: { type: 'color', desc: 'Cheek colour (makeup or a flush).' },
      eyeSize: { type: 'number', default: 1, desc: 'Eye size multiplier (1.15 = large illustrated eyes).' },
      eyeOpen: { type: 'number', default: 1, desc: 'How open the lids are (0.6 = heavy-lidded, 0 = closed).' },
      gaze: { type: 'array', default: [0, 0], desc: 'Where the eyes look: [left/right, up/down] in -1..1.' },
      noseSize: { type: 'number', default: 1, desc: 'Nose size multiplier.' },
      lipFullness: { type: 'number', default: 1, desc: 'Lip fullness multiplier.' },
      mouthWidth: { type: 'number', default: 1, desc: 'Mouth width multiplier (0.8 = a small bow mouth).' },
      jaw: { type: 'number', default: 1, desc: 'Jaw / lower-face width multiplier.' },
      chin: { type: 'number', default: 1, desc: 'Chin height multiplier.' },
      cheeks: { type: 'number', default: 1, desc: 'Cheek fullness multiplier.' },
      browWeight: { type: 'number', default: 1, desc: 'Eyebrow thickness (0.6 = thin pencilled brows).' },
      ears: { type: 'bool', default: true, desc: 'Ears (false under hair or a hat that covers them).' },
      neck: { type: 'bool', default: true, desc: 'Also the neck, from the neck bone up into the skull (hides the join).' },
      neckWidth: { type: 'number', default: 1, desc: 'Neck width multiplier.' },
      smile: { type: 'number', default: 0, desc: 'Degrees the ends of the mouth turn up (4-8 = a closed-lip smile; negative = a frown).' },
      group: { type: 'string', desc: 'Mesh group (default "head").' },
      detail: { type: 'number', desc: 'Voxel size for the head group (default 0.95% of the head height: ~2 mm).' },
    },
    example: { op: 'add_head', lips: '#a8303a', rouge: '#e6a79c', eyeSize: 1.1 },
    apply(state, p) {
      const bone = state.bones.find((b) => b.name === p.name);
      if (!bone) { const h = closestName(p.name, state.bones.map((b) => b.name)); throw new Error(`add_head: no bone '${p.name}'${h ? `; did you mean '${h}'?` : ''}`); }
      if (!Array.isArray(p.gaze) || p.gaze.length !== 2) throw new Error('add_head.gaze: [left/right, up/down], each -1..1');
      const group = p.group || 'head', eyeGroup = `${group}_eyes`;
      const parent = bone.parent && state.bones.find((b) => b.name === bone.parent);
      const neck = p.neck && parent ? { from: { at: `${parent.name}@-0.25`, offset: [0, 0, 0] }, bone: parent.name, width: p.neckWidth } : null;
      const { shapes, size } = headShapes(bone, { ...p, group, eyeGroup, neck });
      // replace an earlier add_head on this bone and the starter body's head / eyes / neck capsule
      const starter = new Set([p.name, 'eye.L', 'eye.R', ...(neck ? [`flesh:${parent.name}`] : [])]);
      const before = state.shapes.length;
      state.shapes = state.shapes.filter((s) => !String(s.id).startsWith(`${p.name}:`) && !(starter.has(s.id) && (s.bone === p.name || s.id.startsWith('flesh:') || /^eye\./.test(s.id))));
      for (const s of shapes) state.shapes.push(s);
      state.settings.groupDetail = { ...(state.settings.groupDetail || {}), [group]: p.detail || r5(size * 0.0095), [eyeGroup]: p.detail || r5(size * 0.0095) };
      return { head: p.name, size: r5(size), group, shapes: shapes.length, replaced: before + shapes.length - state.shapes.length };
    },
  },
};
