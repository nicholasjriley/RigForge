// add_person {build, buildStrength, face, makeup, fit}: exaggerated grown-up figures (a comic-book hero, a film star, a strongman...) and
// faces with character. A build works on any body: either sex, every ancestry, age 18 and up, and the species with a human body.
//   sliders: MakeHuman's own (CC0) sculpt sliders, let past the range people get by chance; shape(P, T): shoulders, waist, hips
//   and neck on the sculpt itself, before anything is cut from it. Clothes, joints and skin weights are read off the same sculpt,
//   so sleeves stay on wider shoulders and every clip still works.
// Strength 1 is the look as drawn; 0.5 is half way there from an ordinary body; 1.4 is a cartoon.
// Adults only (personOptions refuses anyone under 18).
const sm = (a, b, x) => { x = Math.max(0, Math.min(1, (x - a) / (b - a))); return x * x * (3 - 2 * x); }, bell = (x, c, w) => Math.exp(-(((x - c) / w) ** 2));

// features: slider -> amount at strength 1. body: decimetres / shares for shape(). muscle, weight, bust: added to the op's own.
// female / male: more of the same for that sex. style: how much of a style's big head and smoothing is kept, longer legs and neck.
// way: how they stand and walk; fit: how close the clothes are cut
export const BUILDS = {
  hero: {
    about: 'comic-book hero: very broad shoulders, deep chest, narrow waist, strong legs', way: 'bold', fit: 0.85, arms: 0.05,
    muscle: 0.95, features: { 'torso-muscle-dorsi': 0.35, 'torso-muscle-pectoral': 0.8, 'torso-vshape': 0.6, 'upperarm-shoulder-muscle': 0.9, 'upperarm-muscle': 0.9, 'lowerarm-muscle': 0.8, 'upperleg-muscle': 0.7, 'lowerleg-muscle': 0.7, 'stomach-tone': 0.8 },
    body: { shoulders: 0.32, waist: -0.08, chest: 0.1, neck: 0.14, traps: 0.1 },
    female: { features: { 'torso-vshape': -0.35, 'torso-muscle-pectoral': -0.7, 'buttocks-volume': 0.35 }, body: { shoulders: -0.2, waist: -0.07, hips: 0.07, neck: -0.12, traps: -0.06 }, bust: 0.25 }, style: { head: 0.6, relax: 0.25, legs: 1.07 },
  },
  strongman: {
    about: 'strongman: massive all round, thick neck, arms like legs, a solid middle', way: 'stout', fit: 0.45, arms: 0.1,
    muscle: 1, weight: 0.42, features: { 'torso-muscle-dorsi': 0.55, 'torso-muscle-pectoral': 0.9, 'upperarm-shoulder-muscle': 1, 'upperarm-muscle': 1, 'lowerarm-muscle': 1, 'upperarm-scale-depth': 0.5, 'lowerarm-scale-horiz': 0.4, 'upperleg-muscle': 0.8, 'lowerleg-muscle': 0.9, 'torso-scale-depth': 0.5, 'neck-double': -0.4, 'stomach-tone': 0.9 },
    body: { shoulders: 0.5, waist: 0.1, chest: 0.1, neck: 0.2, traps: 0.08 }, female: { body: { shoulders: -0.12, neck: -0.1, traps: -0.03, hips: 0.06, waist: -0.08 }, bust: 0.2 }, style: { head: 0.5, relax: 0.35, legs: 0.98 },
  },
  athlete: {
    about: 'powerful athlete: springy, strong thighs and shoulders, flat stomach, lean', way: 'spring', fit: 0.9, arms: 0.02,
    muscle: 0.75, weight: -0.12, features: { 'torso-muscle-dorsi': 0.45, 'torso-vshape': 0.45, 'upperarm-shoulder-muscle': 0.6, 'upperarm-muscle': 0.45, 'upperleg-muscle': 0.9, 'lowerleg-muscle': 0.8, 'stomach-tone': 1, 'buttocks-volume': 0.35 },
    body: { shoulders: 0.16, waist: -0.09, thighs: 0.05 }, female: { features: { 'torso-vshape': -0.1 }, body: { shoulders: -0.05, hips: 0.03 } }, style: { head: 0.62, relax: 0.35, legs: 1.05 },
  },
  film_star: {
    about: 'film star: long legs, small waist, graceful shoulders; an hourglass or a tailored V', way: 'strut', fit: 1, arms: 0,
    muscle: 0.15, features: { 'stomach-tone': 0.6, 'neck-scale-vert': 0.35, 'neck-scale-horiz': -0.2 }, body: { waist: -0.17 },
    female: { weight: 0.05, bust: 0.62, features: { 'buttocks-volume': 0.6, 'upperleg-scale-horiz': 0.15 }, body: { hips: 0.13, shoulders: 0.02, thighs: 0.05 } }, male: { muscle: 0.4, features: { 'torso-vshape': 0.75, 'upperarm-shoulder-muscle': 0.5, 'torso-muscle-pectoral': 0.4 }, body: { shoulders: 0.24, waist: 0.05, chest: 0.03 } }, style: { head: 0.62, relax: 0.6, legs: 1.09 },
  },
  statuesque: {
    about: 'full figured: broad hips, full chest and arms, a clear waist, stately', way: 'poised', fit: 0.9, arms: 0.05,
    weight: 0.5, muscle: 0.35, features: { 'stomach-tone': 0.75, 'neck-double': -0.35, 'buttocks-volume': 0.7, 'head-fat': -0.25, 'stomach-pregnant': -0.05 }, body: { waist: -0.16, hips: 0.08, shoulders: 0.08, thighs: 0.05 },
    female: { bust: 0.7, body: { hips: 0.05 } }, male: { features: { 'torso-muscle-pectoral': 0.5, 'buttocks-volume': -0.4 }, body: { shoulders: 0.24, hips: -0.09, waist: 0.06 } }, style: { head: 0.62, relax: 0.7, legs: 1.05 },
  },
  elegant: {
    about: 'elegant: very tall and slender, long neck, long limbs, straight back', way: 'poised', fit: 0.9, arms: 0,
    weight: -0.45, muscle: 0.12, features: { 'neck-scale-vert': 0.45, 'neck-scale-horiz': -0.25, 'hand-fingers-length': 0.5, 'torso-scale-horiz': -0.15, 'stomach-tone': 0.5 }, body: { waist: -0.1, shoulders: 0.08 }, female: { body: { hips: 0.05 } }, male: { body: { shoulders: 0.12 } }, tall: 0.12, style: { head: 0.35, relax: 0.6, legs: 1.14, arms: 1.04, neck: 1.03 },
  },
};
export const BUILD_NAMES = Object.keys(BUILDS);

// faces: sliders, the calm look at rest, how large a drawn eye is (eyes), how far the lids rest on the iris (lid), and the brow:
// w thickness, y height, arch, tilt (outer end up), len. Attractive in different ways, on either sex. Cheeks stay full: a hollow cheek
// under a high cheekbone reads as ill, not as beautiful
export const FACE_LOOKS = {
  chiselled: { about: 'strong jaw, high cheekbones, level brows', features: { 'chin-width': 0.3, 'chin-bones': 0.4, 'chin-prominent': 0.25, 'chin-cleft': 0.25, 'cheek-bones': 0.45, 'head-square': 0.12, 'nose-scale-depth': -0.25, 'mouth-scale-horiz': 0.2, 'mouth-lowerlip-volume': 0.25, 'mouth-upperlip-volume': 0.1 }, expression: { smile: 0.22 }, eyes: 0.66, lid: 0.12, brow: { w: 1.05, y: -0.012, arch: 0.25, tilt: 0.1, len: 1 } },
  soft: { about: 'large eyes, small nose, full lips, round cheeks', features: { 'eye-scale': 0.2, 'nose-scale-horiz': -0.4, 'nose-scale-vert': -0.2, 'nose-scale-depth': -0.35, 'nose-point': 0.3, 'mouth-upperlip-volume': 0.4, 'mouth-lowerlip-volume': 0.5, 'mouth-cupidsbow': 0.15, 'chin-width': -0.3, 'chin-height': -0.15, 'cheek-volume': 0.25, 'head-oval': 0.4 }, expression: { smile: 0.34 }, eyes: 0.8, lid: 0.1, brow: { w: 0.85, y: 0.012, arch: 0.5, tilt: 0.22, len: 0.92 } },
  striking: { about: 'almond eyes under relaxed lids, high cheekbones, full lips', features: { 'cheek-bones': 0.6, 'eye-corner2': 0.6, 'mouth-upperlip-volume': 0.45, 'mouth-lowerlip-volume': 0.55, 'mouth-scale-horiz': 0.2, 'chin-width': -0.2, 'chin-prominent': 0.12, 'nose-scale-horiz': -0.3, 'nose-scale-depth': -0.2, 'head-oval': 0.3 }, expression: { smile: 0.24 }, eyes: 0.8, lid: 0.2, brow: { w: 0.92, y: 0.006, arch: 0.7, tilt: 0.3, len: 1.05 } },
  rugged: { about: 'a nose that was broken once, heavy brow, wide jaw, laugh lines', features: { 'nose-hump': 0.4, 'nose-scale-horiz': 0.25, 'nose-width1': 0.15, 'chin-width': 0.45, 'chin-bones': 0.35, 'chin-height': 0.1, 'head-rectangular': 0.2, 'mouth-laugh-lines': 0.4, 'mouth-scale-horiz': 0.2, 'mouth-lowerlip-volume': 0.1 }, expression: { smile: 0.3, squint: 0.15 }, eyes: 0.6, lid: 0.1, brow: { w: 1.3, y: -0.02, arch: 0.15, tilt: -0.1, len: 1 } },
  noble: { about: 'long straight nose, calm lids, even features', features: { 'nose-greek': 0.4, 'nose-scale-horiz': -0.2, 'nose-scale-depth': -0.15, 'cheek-bones': 0.4, 'cheek-volume': 0.05, 'head-oval': 0.4, 'chin-prominent': 0.15, 'mouth-cupidsbow': 0.15, 'mouth-upperlip-volume': 0.15, 'mouth-lowerlip-volume': 0.25 }, expression: { smile: 0.22 }, eyes: 0.74, lid: 0.18, brow: { w: 0.9, y: 0.004, arch: 0.5, tilt: 0.12, len: 1.08 } },
  elfin: { about: 'pointed chin, tilted eyes, small pointed ears', features: { 'chin-width': -0.5, 'chin-triangle': 0.3, 'cheek-bones': 0.5, 'cheek-volume': 0.12, 'eye-corner2': 0.7, 'eye-scale': 0.25, 'nose-scale-horiz': -0.45, 'nose-scale-depth': -0.4, 'nose-point': 0.3, 'ear-shape-pointed': 1, 'ear-scale-vert': 0.45, 'mouth-lowerlip-volume': 0.35, 'mouth-upperlip-volume': 0.25, 'head-triangular': 0.3 }, expression: { smile: 0.32 }, eyes: 0.92, lid: 0.08, brow: { w: 0.72, y: 0.012, arch: 0.45, tilt: 0.75, len: 1 } },
};
const CALM = { eyes: 0.8, lid: 0.1, brow: { w: 1, y: 0, arch: 0.45, tilt: 0.2, len: 1 } }; // (a build without a face)
export const FACE_LOOK_NAMES = Object.keys(FACE_LOOKS);

// one build at a strength, for this sex: every number added up
export function buildOf({ kind, k = 1 }, sex) {
  const B = BUILDS[kind], own = B[sex] || {}, out = { kind, k, muscle: 0, weight: 0, bust: 0, tall: (B.tall || 0) * k, features: {}, body: {} };
  for (const s of [B, own]) { for (const n of ['muscle', 'weight', 'bust']) out[n] += (s[n] || 0) * k; for (const g of ['features', 'body']) for (const [n, v] of Object.entries(s[g] || {})) out[g][n] = (out[g][n] || 0) + v * k; }
  return out;
}
// the style's proportions under a build: less of the big head and of the smoothing that wipes muscle away, longer legs
export function buildStyle(st, { kind, k = 1 }) {
  const s = BUILDS[kind].style, t = Math.min(1, k), to = (a, b) => a + (b - a) * t;
  return { ...st, head: to(st.head, 1 + (st.head - 1) * s.head), relax: Math.round(to(st.relax, st.relax * s.relax)), legs: to(st.legs, Math.max(st.legs, 0.97) * s.legs), ...(s.arms ? { arms: to(st.arms ?? 1, (st.arms ?? 1) * s.arms) } : {}), ...(s.neck ? { neck: to(st.neck ?? 1, (st.neck ?? 1) * s.neck) } : {}) };
}
export function faceLook(face) { // name or {name: share}, or nothing -> {features, expression, eyes, lid, brow}
  const mix = !face ? {} : typeof face === 'string' ? { [face]: 1 } : face, f = {}, e = {}, L = Object.entries(mix), sum = L.reduce((a, [, w]) => a + w, 0), own = Math.min(1, sum);
  for (const [n, w] of L) { for (const [k, v] of Object.entries(FACE_LOOKS[n].features)) f[k] = (f[k] || 0) + v * w; for (const [k, v] of Object.entries(FACE_LOOKS[n].expression)) e[k] = (e[k] || 0) + v * w; }
  const of = (get) => get(CALM) * (1 - own) + (sum ? (own * L.reduce((a, [n, w]) => a + get(FACE_LOOKS[n]) * w, 0)) / sum : 0);
  return { features: f, expression: e, eyes: of((l) => l.eyes), lid: of((l) => l.lid), brow: Object.fromEntries(Object.keys(CALM.brow).map((k) => [k, of((l) => l.brow[k])])) };
}

// The sculpt: moves the points P (decimetres, the pose they were sculpted in), told where they are by the template T.
// Template landmarks: hips 0.4, waist 2.1, chest 4.1, shoulder 5.2 (x 1.7), neck 6; the arms slope down and out from there.
export function shapeBuild(P, T, n, b) {
  const { shoulders = 0, waist = 0, hips = 0, chest = 0, neck = 0, traps = 0, thighs = 0 } = b, zc = 0.12;
  for (let i = 0; i < n; i++) {
    const x = T[i * 3], y = T[i * 3 + 1], z = T[i * 3 + 2], ax = Math.abs(x), sg = Math.sign(x); if (y > 8) continue;
    const arm = Math.max(sm(3.0, 4.7, y) * (ax > 1.2 || y < 5.9 ? 1 : 0), sm(1.85, 2.4, ax)) * (y > -1 ? 1 : 0), trunk = 1 - sm(1.75, 2.3, ax);
    // shoulders: everything from the arm out moves as one, the chest between stretches
    if (shoulders) P[i * 3] += sg * shoulders * sm(0.15, 1.65, ax) * arm;
    let kx = 1, kz = 1;
    if (waist) { const w = bell(y, 2.15, 0.95) * trunk; kx += waist * w; kz += waist * 0.55 * w; }
    if (hips) { const w = bell(y, 0.35, 1.15) * trunk; kx += hips * w; kz += hips * 0.35 * w; }
    if (thighs) { const w = bell(y, -1.3, 1.3) * trunk; P[i * 3] += (x - sg * 0.95) * thighs * 1.6 * w; kz += thighs * 1.6 * w; }
    if (chest) { const w = bell(y, 4.2, 0.95) * (1 - sm(1.3, 1.9, ax)); kz += chest * w; }
    if (neck) { const w = sm(5.35, 5.9, y) * (1 - sm(6.15, 6.75, y)) * (1 - sm(0.75, 1.25, ax)); kx += neck * w; kz += neck * 0.6 * w * (z < 0.55 ? 1 : 0.4); }
    if (kx !== 1) P[i * 3] *= kx; if (kz !== 1) P[i * 3 + 2] = zc + (P[i * 3 + 2] - zc) * kz;
    if (traps) P[i * 3 + 1] += traps * 1.6 * bell(ax, 0.85, 0.5) * bell(y, 5.6, 0.45) * (z < 0.9 ? 1 : 0.4);
  }
}
