// add_insides: skin one sees into. Bones, ribs, veins and organs are laid inside the finished body and baked into its skin
// as they show through it: sharp just under the surface, blurred and fading with depth. An organ may shine: its light comes
// out through the flesh, reddened on the way, with the ribs dark in front of it, and may light the room (a lamp in the GLB).
// The skin stays opaque, so there is nothing to sort: a see-through material shows its own far side and flickers.
//   State: state.insides = [{material, depth, ...}] and state.glowClips = {clip: {level, waves}}.
//   Export: layInsides -> capsules in a grid; insideShade per texel (core/bake.js); phaseAt per vertex (_GLOW) and lamps for web/glow.js.
import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), mix = (a, b, t) => a + (b - a) * t, ss = (a, b, x) => { const t = clamp((x - a) / (b - a || 1e-9)); return t * t * (3 - 2 * t); };
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], len = (a) => Math.hypot(a[0], a[1], a[2]), nrm = (a) => mul(a, 1 / (len(a) || 1)), cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], lerp = (a, b, t) => [0, 1, 2].map((i) => mix(a[i], b[i], t));
const glob = (s) => new RegExp('^' + String(s).split('').map((c) => (c === '*' ? '.*' : c === '?' ? '.' : c.replace(/[.+^${}()|[\]\\/]/g, '\\$&'))).join('') + '$');
const pickBones = (bones, want) => bones.filter((b) => [want].flat().some((w) => glob(w).test(b.name)));
const lin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4), srgb = (c) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055), rng = (n) => { let s = (Math.round(n * 7919) % 2147483646) + 1; return () => ((s = (s * 16807) % 2147483647) / 2147483647); };
const SPINE = new Set(['spine', 'neck', 'tail', 'chest', 'hips', 'root']), W = 14; // (numbers per capsule)

// ---------------------------------------------------------------------------------------------------- the ops
export const makeInsideOps = (parseColor, { resolvePoint }) => {
  const E = 'add_insides', num = (v, a, b, k, e = E) => { if (v != null && !(Number.isFinite(v) && v >= a && v <= b)) throw new Error(`${e}.${k} must be ${a} to ${b} (got ${JSON.stringify(v)})`); };
  const fields = (o, known, what) => { if (!o || typeof o !== 'object' || Array.isArray(o)) throw new Error(`${E}.${what} must be an object`); const odd = Object.keys(o).find((k) => !known.includes(k)); if (odd) throw new Error(`${E}.${what}: unknown '${odd}'. Fields: ${known.join(', ')}`); };
  return {
    add_insides: {
      group: 'materials',
      summary: 'Skin one sees into (a cave fish, a glass frog, a jellyfish, a ghost): the skeleton with ribs, veins and organs show through it, sharp near the surface and blurred deeper down. An organ with glow shines through the flesh with the ribs dark in front of it; light makes it a real lamp on the body. The skin stays opaque (no sorting trouble, works in every engine). Put it after the flesh. Baked exports only.',
      params: {
        material: { type: 'string', required: true, desc: "The skin to look into: the material its flesh uses (an add_skin or add_material name, or a preset in use like 'skin'). Pale, wet skin works best: rough 0.2 to 0.35." },
        depth: { type: 'number', desc: 'How far one sees in, metres: a bone this deep has lost two thirds. Default 1/90 of the body.' },
        clarity: { type: 'number', default: 0.7, desc: '0..1: how strongly the insides cover the skin colour.' },
        skeleton: { type: 'any', desc: "true, false, or {bones: names/patterns (default every bone with flesh), color, size (1 = as made), ribs: names/patterns of the bones that carry ribs (default: spine bones of role spine; false = none), ribsPerBone (default: by length), ribReach: degrees from the back, 30..175 (default 130), spineDepth: metres under the back}. Default true." },
        veins: { type: 'any', desc: 'true, false, or {color, size: metres between branches, amount 0..1}. Default true.' },
        flesh: { type: 'color', default: '#e0605a', desc: 'The colour light takes on as it crosses the flesh.' },
        organs: { type: 'array', desc: "[{name, points: [one or more [x,y,z] or refs like 'chest@0.5' or {at, offset}], radius: number or a list along the points, color, opacity 0..1, glow 0..3 (light through the flesh), reach: metres the glow carries in flesh (default 2 x depth), light: strength of real lamps along it (about 1 for a small creature, 10+ for one of several metres), phase: [from, to] when a glow_clip wave passes its first and last point, 0..1}]" },
      },
      example: { op: 'add_insides', material: 'hide', depth: 0.04, organs: [{ name: 'gut', points: ['chest@0.5', 'spine@0.2'], radius: [0.05, 0.08], color: '#58f0d0', glow: 1, light: 2 }] },
      apply(state, p) {
        num(p.depth, 1e-4, 10, 'depth'); num(p.clarity, 0, 1, 'clarity'); parseColor(p.flesh ?? '#e0605a');
        const by = new Map(state.bones.map((b) => [b.name, b])), match = (w, what) => { for (const x of [w].flat()) if (!state.bones.some((b) => glob(x).test(b.name))) throw new Error(`${E}.${what}: no bone matches '${x}'`); };
        if (![...state.shapes, ...state.solids].some((s) => s.material === p.material)) throw new Error(`${E}: nothing is made of '${p.material}' yet. Materials in use: ${[...new Set([...state.shapes, ...state.solids].map((s) => s.material).filter(Boolean))].join(', ') || '(none: give the flesh a material first)'}`);
        const sk = p.skeleton === true || p.skeleton == null ? {} : p.skeleton; if (sk) { fields(sk, ['bones', 'color', 'size', 'ribs', 'ribsPerBone', 'ribReach', 'spineDepth'], 'skeleton'); if (sk.bones) match(sk.bones, 'skeleton.bones'); if (sk.ribs) match(sk.ribs, 'skeleton.ribs'); if (sk.color) parseColor(sk.color); num(sk.size, 0.1, 5, 'skeleton.size'); num(sk.ribReach, 30, 175, 'skeleton.ribReach'); num(sk.ribsPerBone, 1, 40, 'skeleton.ribsPerBone'); num(sk.spineDepth, 0, 10, 'skeleton.spineDepth'); }
        const ve = p.veins === true || p.veins == null ? {} : p.veins; if (ve) { fields(ve, ['color', 'size', 'amount'], 'veins'); if (ve.color) parseColor(ve.color); num(ve.size, 1e-4, 10, 'veins.size'); num(ve.amount, 0, 1, 'veins.amount'); }
        const organs = (p.organs || []).map((o, i) => { fields(o, ['name', 'points', 'radius', 'color', 'opacity', 'glow', 'reach', 'light', 'phase'], `organs[${i}]`); const n = o.name || `organ_${i + 1}`, w = `organs '${n}'`;
          if (!Array.isArray(o.points) || !o.points.length) throw new Error(`${E}.${w}: points: [[x,y,z] or 'bone@0.5', ...]`); const pts = Number.isFinite(o.points[0]) ? [o.points] : o.points; for (const q of pts) { const v = resolvePoint(by, q); if (!v?.every(Number.isFinite)) throw new Error(`${E}.${w}: ${JSON.stringify(q)} is not a point`); }
          const r = [o.radius ?? 0].flat(); if (!r.length || r.some((x) => !(x > 0))) throw new Error(`${E}.${w}: radius in metres, a number or a list along the points`); num(o.glow, 0, 3, `${w} glow`); num(o.light, 0, 1e5, `${w} light`); num(o.opacity, 0, 1, `${w} opacity`); num(o.reach, 1e-4, 100, `${w} reach`); parseColor(o.color ?? '#8a3038');
          if (o.phase != null && !(Array.isArray(o.phase) && o.phase.length === 2 && o.phase.every((x) => x >= 0 && x <= 1))) throw new Error(`${E}.${w}: phase [from, to], each 0..1`); return { ...o, name: n, points: pts, radius: r }; });
        const twice = organs.find((o, i) => organs.findIndex((q) => q.name === o.name) !== i); if (twice) throw new Error(`${E}: two organs are called '${twice.name}'`);
        const turned = state.settings.textures !== 'bake'; if (turned) state.settings.textures = 'bake';
        state.insides = [...(state.insides || []).filter((x) => x.material !== p.material), { material: p.material, depth: p.depth, clarity: p.clarity ?? 0.7, flesh: p.flesh ?? '#e0605a', skeleton: sk, veins: ve, organs }];
        const own = state.materials?.[p.material], clear = own?.opacity != null; if (clear) { const { opacity, ...rest } = own; state.materials[p.material] = rest; } // (a see-through material is kept out of the baked picture: nothing would show)
        const notes = [...(turned ? ["settings.textures is now 'bake' (the insides only show there)"] : []), ...(clear ? [`'${p.material}' had opacity ${own.opacity}: it is opaque now, and the insides are painted into it`] : [])], lit = organs.filter((o) => o.glow > 0);
        return { material: p.material, organs: organs.length, ...(notes.length ? { note: notes.join('; ') } : {}), ...(lit.length ? { next: 'light that moves: glow_clip {clip, waves:[{t, dur}]} sends a wave along the glowing organs (three.js: web/glow.js; elsewhere the glow is steady)' } : {}) };
      },
    },
    glow_clip: {
      group: 'animation',
      summary: "Light that moves through a body made with add_insides, in step with a clip: waves that run along the glowing organs, and a level that fades or flares. Skin, lamps and glowing beads near an organ follow. Plays in three.js through web/glow.js; other engines show the steady glow.",
      params: {
        clip: { type: 'string', required: true, desc: 'The clip it plays with (it may be added by a later op).' },
        level: { type: 'any', desc: 'Steady brightness: a number, or keys [[t, k], ...]. 1 = as made, 0 = dark. Default 1.' },
        waves: { type: 'array', desc: '[{t: start, dur: seconds to cross, from: 0, to: 1 (phases; swap them to run backwards), width: 0.15 (share of the body lit at once), gain: 2 (added brightness), every: repeat after so many seconds}]' },
      },
      example: { op: 'glow_clip', clip: 'idle', level: 0.3, waves: [{ t: 0.5, dur: 1.2, width: 0.12, gain: 2 }] },
      apply(state, p) {
        if (!state.insides?.some((x) => x.organs.some((o) => o.glow > 0 || o.light > 0))) throw new Error("glow_clip: nothing glows yet. First add_insides {material, organs:[{points, radius, color, glow:1}]}");
        const E2 = 'glow_clip', lv = p.level ?? 1, keys = Array.isArray(lv) ? lv : [[0, lv]]; if (!keys.length || keys.some((k, i) => !Array.isArray(k) || k.length !== 2 || !k.every(Number.isFinite) || k[1] < 0 || (i && k[0] < keys[i - 1][0]))) throw new Error(`${E2}.level: a number or [[t, k], ...] with increasing times`);
        const waves = (p.waves || []).map((w, i) => { const odd = Object.keys(w || {}).find((k) => !['t', 'dur', 'from', 'to', 'width', 'gain', 'every'].includes(k)); if (odd) throw new Error(`${E2}.waves[${i}]: unknown '${odd}'. Fields: t, dur, from, to, width, gain, every`); num(w.t, 0, 1e4, `waves[${i}].t`, E2); num(w.dur, 0.02, 1e4, `waves[${i}].dur`, E2); num(w.width, 0.005, 2, `waves[${i}].width`, E2); num(w.gain, -1, 20, `waves[${i}].gain`, E2); num(w.every, 0.02, 1e4, `waves[${i}].every`, E2); num(w.from, 0, 1, `waves[${i}].from`, E2); num(w.to, 0, 1, `waves[${i}].to`, E2); return { t: w.t ?? 0, dur: w.dur ?? 1, from: w.from ?? 0, to: w.to ?? 1, width: w.width ?? 0.15, gain: w.gain ?? 2, ...(w.every ? { every: w.every } : {}) }; });
        (state.glowClips ||= {})[p.clip] = { level: keys, waves }; return { clip: p.clip, waves: waves.length, look: 'web/glow.js (three.js)' };
      },
    },
  };
};

// ---------------------------------------------------------------------------------------------------- laying it out
export function layInsides(state, bones, parts, table, { parseColor, resolvePoint }) {
  const list = (state.insides || []).map((q) => ({ q, mi: table.map((m, i) => (m.name === q.material ? i : -1)).filter((i) => i >= 0) })).filter((x) => x.mi.length); if (!list.length) return null;
  const by = new Map(bones.map((b) => [b.name, b])), caps = [], looks = [], skins = [], lamps = [], said = { bones: 0, ribs: 0, organs: 0, lamps: 0 };
  let lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (const p of parts) if (p.mats?.some((m) => list.some((x) => x.mi.includes(m)))) for (let i = 0; i < p.positions.length; i++) { const k = i % 3, v = p.positions[i]; if (v < lo[k]) lo[k] = v; if (v > hi[k]) hi[k] = v; }
  const body = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]);
  // the part that is a bone's own flesh, and how far its skin is from a point inside it
  const own = new Map(), trees = new Map(); for (const p of parts) { if (!p.mats || !p.joints) continue; const n = new Map(); for (let i = 0; i < p.mats.length; i++) if (list.some((x) => x.mi.includes(p.mats[i]))) for (let k = 0; k < 4; k++) if (p.weights[i * 4 + k] > 0.3) n.set(p.joints[i * 4 + k], (n.get(p.joints[i * 4 + k]) || 0) + 1); for (const [j, c] of n) if (c > (own.get(j)?.c || 0)) own.set(j, { p, c }); }
  const tree = (p) => { if (!trees.has(p)) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(Float32Array.from(p.positions), 3)); g.setIndex(new THREE.BufferAttribute(Uint32Array.from(p.indices), 1)); trees.set(p, new MeshBVH(g)); } return trees.get(p); };
  const reach = (p, o, d) => { const h = tree(p).raycastFirst(new THREE.Ray(new THREE.Vector3(...o), new THREE.Vector3(...d)), THREE.DoubleSide); return h ? h.distance : null; };
  const cap = (a, ra, b, rb, look, skin, pa = -1, pb = pa) => caps.push([...a, ra, ...b, rb, look, skin, pa, pb, 0, 0]);
  list.forEach(({ q, mi }, sk) => {
    const depth = q.depth ?? body / 90, S = q.skeleton, V = q.veins, rgb = (c) => parseColor(c);
    skins.push({ mi, depth, clarity: q.clarity, flesh: rgb(q.flesh).map(lin) });
    if (S) { const look = looks.push({ bone: true, rgb: rgb(S.color ?? '#f3e3c8'), opacity: 0.85, glow: 0, reach: depth }) - 1, k = S.size ?? 1, want = S.bones ? new Set(pickBones(bones, S.bones).map((b) => b.name)) : null;
      const isSpine = (b) => SPINE.has(b.role) || /^(spine|neck|tail|chest|hips|torso)/i.test(b.name), ribbed = S.ribs === false ? new Set() : new Set((S.ribs ? pickBones(bones, S.ribs) : bones.filter((b) => b.role === 'spine')).map((b) => b.name));
      for (const [j, b] of bones.entries()) { if (b.control || b.fx || b.noSkin || !own.has(j) || (want && !want.has(b.name)) || (!want && b.role === 'eyelid')) continue; const P = own.get(j).p, D = sub(b.tail, b.head), l = len(D); if (l < 1e-5) continue; const T = mul(D, 1 / l), up0 = Math.abs(T[1]) > 0.94 ? [0, 0, -1] : [0, 1, 0], up = nrm(sub(up0, mul(T, dot(up0, T)))), side = cross(up, T);
        const at = (u) => lerp(b.head, b.tail, u), round = [0, 1, 2, 3, 4, 5].map((i) => { const a = (i / 6) * 2 * Math.PI; return reach(P, at(0.5), add(mul(up, Math.cos(a)), mul(side, Math.sin(a)))); }).filter((x) => x > 0), R = round.length ? Math.min(...round) : 0; if (!(R > 0)) continue; said.bones++;
        if (!isSpine(b)) { const r = R * 0.27 * k; cap(at(0.06), r, at(0.94), r * 0.85, look, sk); cap(at(0.05), r * 1.55, at(0.07), r * 1.55, look, sk); cap(at(0.93), r * 1.4, at(0.95), r * 1.4, look, sk); continue; }
        // vertebrae under the back, each with its thorn
        const r = R * 0.13 * k, n = Math.max(1, Math.round(l / (r * 3.6))), deep = S.spineDepth ?? depth * 0.55; for (let i = 0; i < n; i++) { const o = at((i + 0.5) / n), top = reach(P, o, up) ?? R, c = add(o, mul(up, Math.max(0, top - deep - r))), h = (l / n) * 0.34; cap(sub(c, mul(T, h)), r, add(c, mul(T, h)), r, look, sk); cap(c, r * 0.5, add(add(c, mul(up, Math.min(deep * 0.5, r * 1.8))), mul(T, -h * 0.7)), r * 0.28, look, sk); for (const x of [1, -1]) cap(c, r * 0.45, add(c, add(mul(side, x * r * 2.1), mul(T, -h * 0.5))), r * 0.25, look, sk); }
        if (ribbed.has(b.name)) { const N = S.ribsPerBone ?? Math.max(1, Math.round(l / (R * 0.34))), rr = R * 0.05 * k, A = ((S.ribReach ?? 130) * Math.PI) / 180, M = 11; for (let i = 0; i < N; i++) for (const x of [1, -1]) { const u = (i + 0.5) / N, line = []; for (let m = 0; m <= M; m++) { const a = 0.12 + (A - 0.12) * (m / M), o = add(at(u), mul(T, (l / N) * (0.25 - 0.95 * Math.sin((m / M) * 1.7)))), d = add(mul(up, Math.cos(a)), mul(side, x * Math.sin(a))), h = reach(P, o, d); if (h == null) break; line.push(add(o, mul(d, Math.max(h * 0.3, h - depth * 0.42 - rr)))); } for (let m = 0; m + 1 < line.length; m++) cap(line[m], rr * mix(1.15, 0.55, m / M), line[m + 1], rr * mix(1.15, 0.55, (m + 1) / M), look, sk); if (line.length > 1) said.ribs++; } } } }
    if (V) { const look = looks.push({ bone: true, vein: true, rgb: rgb(V.color ?? '#7a2038'), opacity: 0.35 + 0.65 * (V.amount ?? 0.5), glow: 0, reach: depth }) - 1, size = V.size ?? body / 45, rnd = rng(sk + 11), laid = []; let tree = 0;
      for (const [j, b] of bones.entries()) { if (b.control || b.fx || b.noSkin || !own.has(j) || b.role === 'eyelid') continue; const P = own.get(j).p, D = sub(b.tail, b.head), l = len(D); if (l < 1e-5) continue; const T = mul(D, 1 / l), up0 = Math.abs(T[1]) > 0.94 ? [0, 0, -1] : [0, 1, 0], up = nrm(sub(up0, mul(T, dot(up0, T)))), side = cross(up, T), at = (u) => lerp(b.head, b.tail, u), R = reach(P, at(0.5), side); if (!(R > 0)) continue;
        // a vessel wanders over the body in (place along the bone, angle round it), each step one size long, and splits as it thins
        // (it turns gently, and where it meets another vessel it joins it and ends: they never cross)
        const grow = (u, a, du, da, r, left, from = null) => { let last = from, turn = (rnd() - 0.5) * 0.3; const me = ++tree; for (let i = 0; i < left; i++) { if (u < -0.35 || u > 1.35) return; const d = add(mul(up, Math.cos(a)), mul(side, Math.sin(a))), h = reach(P, at(u), d); if (h == null || h > R * 2.6) return; const p = add(at(u), mul(d, h - Math.max(r * 1.4, depth * 0.12))), met = i > 1 || !from ? laid.find((q) => q.me !== me && len(sub(q.p, p)) < size * 0.3) : null; if (met && !last) return; if (met) { cap(last, r, met.p, r * 0.9, look, sk); return; } laid.push({ p, me }); if (last && len(sub(p, last)) < size * 2.5) cap(last, r, p, r * 0.955, look, sk); last = p; said.veins = (said.veins || 0) + 1; turn = turn * 0.7 + (rnd() - 0.5) * 0.42; const c = Math.cos(turn), s = Math.sin(turn); [du, da] = [du * c - da * s, du * s + da * c]; u += (du * size * 0.28) / l; a += (da * size * 0.28) / h; r *= 0.955; if (r < size * 0.01) return; if (i > 2 && rnd() < 0.2) { const k = rnd() < 0.5 ? 0.75 : -0.75, c2 = Math.cos(k), s2 = Math.sin(k); grow(u, a, du * c2 - da * s2, du * s2 + da * c2, r * 0.68, left - i - 1, p); } } };
        const big = R > size * 1.3, n = big ? Math.max(1, Math.round(l / (size * 1.5))) : 2; for (let i = 0; i < n; i++) for (const x of [1, -1]) if (big) grow((i + rnd()) / n, x * (0.25 + rnd() * 0.5), (rnd() - 0.5) * 0.9, x, Math.min(size * 0.055, R * 0.05), Math.ceil((R * 2.4) / (size * 0.28))); else grow(rnd() * 0.15, x * (0.55 + i * 1.05 + rnd() * 0.3), 1, (rnd() - 0.5) * 0.3, Math.min(size * 0.045, R * 0.09), Math.ceil(l / (size * 0.28)) + 1); } }
    q.organs.forEach((o, oi) => { said.organs++; const pts = o.points.map((x) => resolvePoint(by, x)), R = (u) => { const x = u * (o.radius.length - 1), i = Math.min(Math.max(0, o.radius.length - 2), Math.floor(x)); return o.radius.length === 1 ? o.radius[0] : mix(o.radius[i], o.radius[i + 1], x - i); }, c = rgb(o.color ?? '#8a3038');
      const look = looks.push({ rgb: c, opacity: o.opacity ?? 0.6, glow: o.glow ?? 0, reach: o.reach ?? depth * 2 }) - 1, n = pts.length - 1, phase = o.phase ?? [0, 1], ph = (u) => mix(phase[0], phase[1], u), cum = [0]; for (let i = 0; i < n; i++) cum.push(cum[i] + len(sub(pts[i + 1], pts[i]))); const L = cum[n] || 1, U = cum.map((x) => x / L);
      if (!n) cap(pts[0], R(0), add(pts[0], [0, 1e-5, 0]), R(0), look, sk, ph(0.5)); else for (let i = 0; i < n; i++) cap(pts[i], R(U[i]), pts[i + 1], R(U[i + 1]), look, sk, ph(U[i]), ph(U[i + 1]));
      if (o.light > 0) { const N = n ? Math.min(4, Math.max(1, Math.round(cum[n] / (body * 0.16)))) : 1; for (let i = 0; i < N; i++) { const u = n ? (i + 0.5) / N : 0.5, s = u * (cum[n] || 0); let e = 0; while (e < n - 1 && s > cum[e + 1]) e++; const at = n ? lerp(pts[e], pts[e + 1], (s - cum[e]) / (cum[e + 1] - cum[e] || 1)) : pts[0]; let best = null, bd = 1e9; for (const b of bones) { if (b.control || b.fx) continue; const d = sub(b.tail, b.head), t = clamp(dot(sub(at, b.head), d) / (dot(d, d) || 1)), dd = len(sub(at, add(b.head, mul(d, t)))); if (dd < bd) { bd = dd; best = b; } } lamps.push({ name: N > 1 ? `${o.name}_${i + 1}` : o.name, bone: best.name, at, rgb: c, power: o.light / N, phase: ph(u) }); } } });
  });
  said.lamps = lamps.length; if (!caps.length) return null; for (const l of looks) l.lin = l.rgb.map(lin);
  const D = new Float32Array(caps.flat()); return { D, looks, skins, lamps, said, body, phased: looks.some((l) => l.glow > 0) };
}

// ---------------------------------------------------------------------------------------------------- shading
// two grids over the capsules, each capsule as wide as it can be seen: fine for bones and veins, coarse for what shines far
export function insideGrid(I) {
  const { D, looks, skins } = I, n = D.length / W, mk = (want) => { const far = (i) => { const l = looks[D[i * W + 8]], s = skins[D[i * W + 9]]; return Math.max(D[i * W + 3], D[i * W + 7]) + (want ? l.reach * 6 : s.depth * (l.vein ? 1.2 : 3.6)); }, L = []; for (let i = 0; i < n; i++) if ((looks[D[i * W + 8]].glow > 0) === want) L.push(i); if (!L.length) return () => []; let f0 = 0; for (const i of L) f0 += far(i); const cell = Math.max((f0 / L.length) * 0.5, 1e-4), cells = new Map(), key = (x, y, z) => x * 4194304 * 4096 + y * 65536 + z;
    for (const i of L) { const o = i * W, f = far(i), a = [0, 1, 2].map((k) => Math.floor((Math.min(D[o + k], D[o + 4 + k]) - f) / cell)), b = [0, 1, 2].map((k) => Math.floor((Math.max(D[o + k], D[o + 4 + k]) + f) / cell)); for (let x = a[0]; x <= b[0]; x++) for (let y = a[1]; y <= b[1]; y++) for (let z = a[2]; z <= b[2]; z++) { const k = key(x, y, z); let c = cells.get(k); if (!c) cells.set(k, (c = [])); c.push(i); } }
    return (p) => cells.get(key(Math.floor(p[0] / cell), Math.floor(p[1] / cell), Math.floor(p[2] / cell))) || []; };
  const skinOf = new Map(); skins.forEach((s, k) => s.mi.forEach((m) => skinOf.set(m, k)));
  return { ...I, skinOf, grids: [mk(false), mk(true)], dd: new Float64Array(looks.length), vis: new Float64Array(looks.length), lit: new Float64Array(looks.length) };
}
// base, emi: the texel's colour and glow (3 floats at o * 3), p: its place, n: which way the skin faces
export function insideShade(G, mi, p, n, base, emi, o) {
  const k = G.skinOf.get(mi); if (k == null) return false; const s = G.skins[k], { D, looks, dd, vis, lit } = G, dx = -n[0], dy = -n[1], dz = -n[2]; dd.fill(1e9); vis.fill(0); lit.fill(0);
  for (const grid of G.grids) for (const i of grid(p)) { const c = i * W; if (D[c + 9] !== k) continue; const L = D[c + 8], l = looks[L], ex = D[c + 4] - D[c], ey = D[c + 5] - D[c + 1], ez = D[c + 6] - D[c + 2], vx = p[0] - D[c], vy = p[1] - D[c + 1], vz = p[2] - D[c + 2], ee = ex * ex + ey * ey + ez * ez || 1e-12, ev = ex * vx + ey * vy + ez * vz, r0 = D[c + 3], r1 = D[c + 7];
    if (l.glow > 0) { const u = clamp(ev / ee), g = Math.hypot(vx - ex * u, vy - ey * u, vz - ez * u) - mix(r0, r1, u); if (g < dd[L]) dd[L] = g; }
    // looking straight in: where the line of sight passes nearest to the capsule
    const de = dx * ex + dy * ey + dz * ez, dv = dx * vx + dy * vy + dz * vz, det = ee - de * de; let u = det > 1e-12 ? clamp((ev - de * dv) / det) : 0; const t = Math.max(0, de * u - dv); u = clamp((ev + de * t) / ee); const h = Math.hypot(vx + dx * t - ex * u, vy + dy * t - ey * u, vz + dz * t - ez * u), r = mix(r0, r1, u), z = Math.max(0, t - r), blur = 0.42 * z + r * 0.12, edge = 1 - ss(r * 0.72 - blur * 0.5, r + blur, h); if (edge <= 0) continue;
    const a = edge * Math.exp(-z / s.depth) * (r / (r + blur * 0.35)); if (a > vis[L]) vis[L] = a; if (l.glow > 0) { const b = edge * Math.exp(-z / l.reach); if (b > lit[L]) lit[L] = b; } }
  const b = o * 3, put = (L) => { const q = vis[L] * looks[L].opacity * s.clarity; for (let c = 0; c < 3; c++) base[b + c] = mix(base[b + c], looks[L].rgb[c], q); }; let cover = 0;
  for (let L = 0; L < looks.length; L++) if (vis[L] > 0 && !looks[L].bone) put(L); for (let L = 0; L < looks.length; L++) if (vis[L] > 0 && looks[L].bone) { cover = 1 - (1 - cover) * (1 - vis[L] * (looks[L].vein ? 0.75 * looks[L].opacity : 1)); put(L); }
  // light adds up in linear light, then goes back to the picture's sRGB
  let on = false, e0 = 0, e1 = 0, e2 = 0; const dark = 1 - 0.86 * ss(0.05, 0.75, cover); for (let L = 0; L < looks.length; L++) { const l = looks[L]; if (!(l.glow > 0) || dd[L] > 1e8) continue; const x = Math.max(0, dd[L]) / l.reach, g = l.glow * (0.6 * Math.exp(-x) + 0.5 * lit[L]) * dark, f = Math.min(2.5, x * 0.4); if (g < 0.0015) continue; on = true; e0 += g * l.lin[0] * s.flesh[0] ** f; e1 += g * l.lin[1] * s.flesh[1] ** f; e2 += g * l.lin[2] * s.flesh[2] ** f; }
  if (on) { emi[b] = srgb(Math.min(1, lin(emi[b]) + e0)); emi[b + 1] = srgb(Math.min(1, lin(emi[b + 1]) + e1)); emi[b + 2] = srgb(Math.min(1, lin(emi[b + 2]) + e2)); }
  return on;
}
// when a wave passes a vertex: the phase of the nearest glowing organ; -1 = it does not follow (an eye, a lamp of its own)
export function phaseOf(I, p, follow) {
  const out = new Float32Array(p.positions.length / 3).fill(-1), { D, looks } = I, caps = []; for (let i = 0; i < D.length / W; i++) if (looks[D[i * W + 8]].glow > 0) caps.push(i * W); if (!caps.length) return out;
  for (let i = 0; i < out.length; i++) { const P = [p.positions[i * 3], p.positions[i * 3 + 1], p.positions[i * 3 + 2]]; let best = 1e9, ph = -1, r = 0; for (const c of caps) { const e = [D[c + 4] - D[c], D[c + 5] - D[c + 1], D[c + 6] - D[c + 2]], v = [P[0] - D[c], P[1] - D[c + 1], P[2] - D[c + 2]], u = clamp(dot(v, e) / (dot(e, e) || 1e-12)), g = Math.hypot(v[0] - e[0] * u, v[1] - e[1] * u, v[2] - e[2] * u) - mix(D[c + 3], D[c + 7], u); if (g < best) { best = g; ph = mix(D[c + 10], D[c + 11], u); r = looks[D[c + 8]].reach; } } if (follow || best < r * 5) out[i] = ph; }
  return out;
}
