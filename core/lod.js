// LODs (add_lods): lower-detail copies of every part for distance rendering. Each level re-simplifies the finished
// LOD0 mesh down to a triangle budget, per part with two simplifiers (add_lods {simplify: 'best'}, the default),
// keeping the better result: quadric edge collapse (simplifyPaper, core/papercraft.js: no flips, no slivers,
// watertight) and manifold's own simplify (the only one before Dec 4). Then every
// surviving vertex takes its attributes from the closest point on LOD0: skin weights (barycentric blend, top 4),
// colour, metal/rough/emissive, material, smooth normals and morph deltas. So a LOD bends on the same skeleton, plays
// the same clips and keeps its blend shapes; only the triangle count changes. Deviation (how far LOD0's surface is
// from the LOD's, and on which bone) says what a level lost: "LOD3 loses the antennae".
import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { webLevel } from './membrane.js';
import { manifold, vertexNormals, personAt, build as buildState } from './build.js';
import { r4, hyp3 } from './math.js';
import { materialAreas, matcher } from './contract.js';
import { hullLevel, checkHullLevel, makeHullLevel, HULL_LEVELS } from './hulllod.js';
// (papercraft.js is loaded on first use: through template.js it imports ops.js, which imports this file)
let simplifyPaper = null;

const DEFAULTS = { levels: [0.5, 0.25, 0.1], files: true, embed: 'msft', minTris: 48, drop: true, simplify: 'best' };
// never dropped, whatever their size: the features a face is read by, and things that glow (a lamp, a beacon)
// (matched per word of the name: eye_l, leftEye, eyeball, head_lamp; not 'gear' or 'rear')
const KEEP_WORDS = /^(eye\w*|pupil|iris|lens|visor|lamp|lights?|glow\w*|beacon|mouth|teeth|tooth|nose|ears?|brows?|lids?)$/i;
const keepName = (n) => String(n || '').replace(/([a-z])([A-Z])/g, '$1 $2').split(/[^A-Za-z]+/).some((w) => KEEP_WORDS.test(w));
const glob = (g) => new RegExp('^' + g.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.') + '$', 'i');
// Game levels, the ones gearfall's tools/slim.mjs makes for the game (named in add_lods levels, or an object):
//   error     absolute: no part strays further than this many metres from the full mesh (the camera is the same for
//             every model, so a size-relative error let a 20 m model lose its round lights)
//   thin      ...and never more than this fraction of its thinnest piece (a 5 mm lamp lens at a 1 cm error flattens
//             and z-fights its housing)
//   ratio     also stop at this share of a part's triangles (0 = as few as the error allows)
//   dropBelow parts (solids, flesh groups, merged pieces) whose box diagonal is under this many metres leave the level
//   keepBills bill / jaw / beak / mandible parts keep every triangle (edge collapse bent small bills off the midline)
export const GAME_LEVELS = { lite: { error: 0.01, thin: 0.15, ratio: 0, keepBills: true }, far: { error: 0.06, thin: 0.8, ratio: 0.25, dropBelow: 0.3 } };
const BILL = /^(bill|jaw|beak|mandible)/i;
// a level entry as a game level ({name, error, thin, ratio, dropBelow, keepBills}) or null
export function gameLevel(v) {
  if (typeof v === 'string') return GAME_LEVELS[v] ? { name: v, ...GAME_LEVELS[v] } : null;
  if (!v || typeof v !== 'object' || Array.isArray(v) || v.kind === 'hull') return null;
  const base = v.like ? GAME_LEVELS[v.like] : null;
  if (v.like && !base) throw new Error(`add_lods.levels: like '${v.like}' is not a game level (${Object.keys(GAME_LEVELS).join(', ')})`);
  const o = { thin: 0.15, ratio: 0, ...(base || {}), ...v, name: v.name || v.like || 'custom' };
  delete o.like;
  return o;
}
// team-tint materials: the contract's required ones, else the usual names (*_signal, *_armour, team*, tint*)
const tintTest = (state) => (state.contract?.materials?.require ? matcher(state.contract.materials.require) : (n) => /(^|_)(signal|armou?r|team|tint)(_|$)/i.test(n));
export const LOD_OPS = {
  add_lods: {
    group: 'export',
    summary: 'Levels of detail: lower-triangle copies of the model that bend on the same skeleton, play the same clips and keep the blend shapes. export_glb writes them as <out>_LOD1.glb, _LOD2.glb... (complete GLBs, any engine) and embeds them in the main GLB with MSFT_lod; render lod:N shows a level; export reports how far each level strays from the full mesh and where. check {lodClash: true} (opt-in, seconds on a busy rig) runs the rigid clash test on every ratio / game level in the same poses as the full mesh and warns lod-clash for part pairs that intersect only at that level (a simplified wheel, brush, spreader, beacon or roof fan through its housing), with level, parts, clip, time, cm^3 and depth.',
    params: {
      levels: { type: 'array', default: DEFAULTS.levels, desc: 'One entry per level after LOD0: a fraction of the full triangle count (0.5) or a triangle count (2000). Each level smaller than the one before. Or a GAME level, made the way gearfall\'s slim.mjs makes the lite and far models: "lite" (absolute error 1 cm, capped at 15% of each piece\'s thinnest side, bills keep every triangle) or "far" (6 cm, 80% of the thinnest side, at most a quarter of the triangles, parts under 0.3 m across dropped), or an object {error: metres, thin: 0.15, ratio: 0, dropBelow: metres, keepBills, like: "lite"|"far"} to tune one. A game level lists every part it drops and flags team-tint area (contract materials.require, else *_signal / *_armour) it loses (check: lod-dropped, lod-tint). The last entry may be "proxy": a box per rigid bone (add_building: per chunk, plus roofs and roof huts) with the detailed model BAKED onto it as a texture (windows, doors, signs, glow), ~12 tris a chunk; it plays the same clips (destruction_clip). Or a HULL level, for ultra-low-poly rigid models (settings.style "faceted", hull solids, add_vehicle), where a simplifier has nothing to collapse: "hull_mid" / "hull_far" replace every part riding one bone with the hull of a few of its own corners (mid: 10/7/5 by size, far: 6/5/4), drop parts under 3% / 9% of the model\'s size, merge alike parts on one bone (mid: same colour; far: same settings.tint channel), grow each back toward its volume inside its own box, shade smooth: about half / a third of the triangles and 1/10 of the vertices; or {kind: "hull", like: "mid"|"far", drop, merge (false|ratio), match ("colour"|"channel"), points: [big, mid, small], grow, shade ("smooth"|"flat"), at (screen share it takes over at; mid 0.075, far 0.022)}. Skinned parts, blend-shape parts and concave parts stay as they are (guide {topic: "lowpoly"}).' },
      proxy: { type: 'object', desc: 'Proxy level settings: {texels: pixels per metre (6), maxSize (1024), minSize (64), size (fixed px, overrides texels), depth: how far out the projection rays start, m (1.6 = past balconies and awnings), samples: rays per texel 1|2|4 (4), orm: true = also bake a metal/rough texture (default: one roughness for the box), alpha: true = rays cross each bone\'s whole detail and texels that miss it are transparent (MASK alpha): the box keeps only the model\'s silhouette (legs, antennae, a tree), shape: "box" (default) or "cards" = three crossed two-faced cards through each bone\'s centre instead of a box, same 12 tris, alpha on: for spindly or organic parts}.' },
      coverage: { type: 'array', desc: 'MSFT_screencoverage: screen-height fraction above which each level (LOD0 first) is used, one more value than levels (the last = cull below). Default from the ratios (0.5 x sqrt(next ratio)).' },
      files: { type: 'bool', default: true, desc: 'export_glb also writes <out>_LOD1.glb...: each a complete rigged, animated GLB.' },
      embed: { type: 'enum', enum: ['msft', 'nodes', 'none'], default: 'msft', desc: 'In the main GLB: msft = MSFT_lod (Babylon.js; loaders that ignore it show LOD0 only), nodes = every level as sibling meshes <part>_LOD1... in the scene sharing the skin (for your own LOD group; viewers that ignore LODs draw them overlapping), none.' },
      minTris: { type: 'number', default: DEFAULTS.minTris, desc: 'No part goes below this many triangles (small parts like eyes stay round).' },
      drop: { type: 'any', default: true, desc: 'Leave small SOLIDS out of the lower levels: true = any solid whose largest side is under 2x the level\'s error cap (1% of the model\'s diagonal at LOD1, doubling per level), a number = that size in metres at LOD1 (doubling per level), false = keep every solid. Never dropped: flesh, solids named like eyes / pupils / lenses / visors / lamps / lights / mouths / ears, glowing ones, ones with blend shapes, and keep.' },
      people: { type: 'bool', default: false, desc: 'Thin an add_person person too, by building the same person again for each level: clothes stay in order, and the eyes, lashes, teeth and glasses get plainer or leave. New ops get true. Without it a person stays at almost full detail (its skin and clothes are open surfaces).' },
      keep: { type: 'array', desc: 'Solid, part or bone names (* and ? wildcards) never dropped, e.g. ["antenna*", "badge"].' },
      simplify: { type: 'enum', enum: ['best', 'quadric', 'manifold'], default: DEFAULTS.simplify, desc: 'How triangles are removed. best (default): both below, per part, keeping the one closer to the full mesh at about the same count (else the one with fewer triangles); about twice the time. quadric: quadric edge collapse that never flips a face or makes a sliver (often half the error of manifold). manifold: manifold\'s own simplify (the only one before Dec 2026). quadric falls back to manifold for a part it cannot simplify within the level\'s error.' },
    },
    example: { op: 'add_lods', levels: [0.5, 0.2, 0.06] },
    apply(state, p) {
      if (!p.levels.length) throw new Error('add_lods: levels needs at least one entry, e.g. [0.5, 0.25, 0.1]');
      if (p.levels.slice(0, -1).includes('proxy')) throw new Error('add_lods.levels: "proxy" must be the last level');
      let prev = Infinity;
      for (const v of p.levels) {
        if (v === 'proxy') continue;
        const HL = hullLevel(v);
        if (HL) { checkHullLevel(HL); continue; }
        const G = gameLevel(v);
        if (G) {
          if (!(G.error > 0)) throw new Error(`add_lods.levels: game level '${G.name}' needs error > 0 (metres)`);
          if (!(G.thin > 0 && G.thin <= 1)) throw new Error(`add_lods.levels: game level '${G.name}' thin must be in (0, 1]`);
          if (!(G.ratio >= 0 && G.ratio < 1)) throw new Error(`add_lods.levels: game level '${G.name}' ratio must be in [0, 1)`);
          if (G.dropBelow != null && !(G.dropBelow >= 0)) throw new Error(`add_lods.levels: game level '${G.name}' dropBelow must be metres >= 0`);
          continue;
        }
        if (typeof v === 'string') throw new Error(`add_lods.levels: '${v}' is not a level (a fraction, a triangle count, "proxy", a game level: ${Object.keys(GAME_LEVELS).join(', ')}, or a hull level: ${Object.keys(HULL_LEVELS).map((k) => `hull_${k}`).join(', ')})`);
        if (typeof v !== 'number' || !(v > 0) || (v >= 1 && v < 4) || (v > 1 && v !== Math.round(v))) throw new Error(`add_lods.levels: ${JSON.stringify(v)} is neither a fraction (0 < x < 1) nor a triangle count (an integer >= 4)`);
        if (v < 1 && prev < 1 && v >= prev) throw new Error(`add_lods.levels: each level must be smaller than the one before (${prev} then ${v})`);
        if (v >= 1 && prev >= 1 && prev !== Infinity && v >= prev) throw new Error(`add_lods.levels: each level must be smaller than the one before (${prev} then ${v})`);
        prev = v; // (fractions and counts can't be compared before a build: each kind is checked on its own)
      }
      if (p.coverage && (p.coverage.length !== p.levels.length + 1 || p.coverage.some((c, i) => typeof c !== 'number' || c <= 0 || c > 1 || (i && c >= p.coverage[i - 1]))))
        throw new Error(`add_lods.coverage: ${p.levels.length + 1} decreasing numbers in (0, 1], one per level with LOD0 first (the last = cull below)`);
      if (!(p.minTris >= 4)) throw new Error('add_lods.minTris: at least 4');
      if (p.proxy != null) {
        if (typeof p.proxy !== 'object' || Array.isArray(p.proxy)) throw new Error('add_lods.proxy: an object, e.g. {alpha: true} or {shape: "cards"}');
        if (p.proxy.alpha != null && typeof p.proxy.alpha !== 'boolean') throw new Error('add_lods.proxy.alpha: true or false');
        if (p.proxy.shape != null && !['box', 'cards'].includes(p.proxy.shape)) throw new Error('add_lods.proxy.shape: "box" or "cards"');
        if (p.proxy.shape === 'cards' && p.proxy.alpha === false) throw new Error('add_lods.proxy: cards need alpha (an opaque card is a flat rectangle); leave alpha out');
      }
      if (p.drop != null && typeof p.drop !== 'boolean' && !(typeof p.drop === 'number' && p.drop > 0)) throw new Error('add_lods.drop: true, false or a size in metres (> 0)');
      if (p.keep != null && (!Array.isArray(p.keep) || p.keep.some((k) => typeof k !== 'string'))) throw new Error('add_lods.keep: a list of names, e.g. ["antenna*", "badge"]');
      const c = { ...p }; delete c.op;
      state.lods = c;
      return { lods: p.levels.length };
    },
  },
  remove_lods: { group: 'export', summary: 'No LOD levels.', params: {}, apply(state) { delete state.lods; } },
};

const triCount = (p) => p.indices.length / 3;
const totalTris = (parts) => parts.reduce((a, p) => a + triCount(p), 0);

// Level settings resolved against the built mesh: [{level, ratio}] and MSFT_screencoverage [LOD0..LODn].
// Coverage: level i is drawn while the model covers at least coverage[i] of the screen height; below the last value
// it is culled. A level with a fraction r of the triangles holds up at sqrt(r) of the size, so by default level i
// hands over where level i+1 is good enough: 0.6 x sqrt(r[i+1]), and the last level culls below 1%.
export function lodPlan(state, built) {
  const cfg = { ...DEFAULTS, ...state.lods }, total = totalTris(built.parts);
  const made = built._lods?.levels;
  const levels = cfg.levels.map((v, i) => {
    if (v === 'proxy') return { level: i + 1, proxy: true, ratio: built._proxyRatio || 0.05 };
    const HL = hullLevel(v);
    if (HL) return { level: i + 1, hull: HL, ratio: made?.[i]?.ratio || (HL.like === 'far' ? 0.3 : 0.5) };
    const G = gameLevel(v);
    // (a game level's share of the triangles is known once it is made; before that a guess)
    if (G) return { level: i + 1, game: G, ratio: made?.[i]?.ratio || G.ratio || 0.5 };
    return { level: i + 1, ratio: v < 1 ? v : Math.min(1, v / total) };
  });
  // (a hull level takes over at its own screen share: the flow agents' 80 px and 24 px of a 1080 px screen; after a
  // hull level the model is culled below ~3 px, not 1%: a crowd's far end stays)
  const coverage = cfg.coverage || [...levels.map((l) => (l.hull ? l.hull.at : r4(0.6 * Math.sqrt(l.ratio)))), levels.at(-1)?.hull ? 0.003 : 0.01];
  if (!cfg.coverage && levels.some((l) => l.hull)) for (let i = 1; i < coverage.length; i++) coverage[i] = Math.min(coverage[i], r4(coverage[i - 1] * 0.8));
  return { cfg, total, levels, coverage };
}

// The levels for a build (cached on the build object: export, the LOD files and render share them).
export async function makeLods(state, built) {
  simplifyPaper ??= (await import('./papercraft.js')).simplifyPaper;
  if (!state.lods) return [];
  const key = JSON.stringify(state.lods);
  if (built._lods?.key === key) return built._lods.levels;
  const W = await manifold();
  const { cfg, levels } = lodPlan(state, built);
  // (the simplifier's units, made on first use: a hull level needs none)
  let src0 = null;
  const srcOf = () => (src0 ??= built.parts.map((p) => units(W, p)));
  // error cap per level, from the model's size (0.5% of its diagonal at LOD1, doubling per level): small, already
  // lean parts (an axe head's bevel, a helmet rim) stay as they are instead of being halved into a different shape
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const p of built.parts) for (let i = 0; i < p.positions.length; i++) { const k = i % 3; lo[k] = Math.min(lo[k], p.positions[i]); hi[k] = Math.max(hi[k], p.positions[i]); }
  const diag = hyp3(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]);
  const out = [], tolStart = new Map();
  const keepRes = (cfg.keep || []).map(glob), kept = (...names) => names.some((n) => n && (keepName(n) || keepRes.some((r) => r.test(n))));
  // add_person parts are open cloth and skin, which no simplifier here can thin: they are built again (makePerson)
  const who = cfg.people && state.person ? built.parts.filter((p) => p.person) : [], own = new Set([...who, ...built.parts.filter((p) => p.web)]);
  for (const L of levels) {
    if (L.proxy) { out.push(await proxyLevel(state, built, L, cfg.proxy || {})); continue; }
    if (L.hull) {
      const T = state.settings?.tint, team = tintTest(state);
      const isTint = T ? (m) => (T[m] ?? T[m.replace(/_\d+$/, '')] ?? 0) > 0 : team;
      out.push(makeHullLevel(state, built, L, { W, vertexNormals, deviation, materialAreas, isTint, keep: (...names) => names.some((n) => n && keepRes.some((r) => r.test(n))) }));
      continue;
    }
    if (L.game) { out.push(makeGameLevel(state, built, srcOf(), L, cfg, kept, who)); continue; }
    const t0 = Date.now(), notes = [], cap = diag * 0.005 * 2 ** (L.level - 1), capped = [], dropped = [], full = [];
    // drop: solids smaller than this leave the level (true = 2x the cap; a number = metres at LOD1, doubling)
    const dropSize = cfg.drop === false ? 0 : typeof cfg.drop === 'number' ? cfg.drop * 2 ** (L.level - 1) : cap * 2;
    const parts = [], src = srcOf();
    built.parts.forEach((p, k) => {
      if (own.has(p)) return;
      const units = [];
      for (const [j, u] of src[k].entries()) {
        if (u.solid && dropSize && u.size < dropSize && !kept(u.name, p.name, p.bone) && !u.glows) { dropped.push(u.name); continue; }
        const target = Math.max(cfg.minTris, Math.round(triCount(u.p) * L.ratio));
        if (triCount(u.p) <= target) { units.push(u.p); continue; }
        if (!u.m) { notes.push(unitNote(u, p)); units.push(u.p); continue; }
        const key = `${k}:${j}`, s = simplifyTo(u, target, tolStart.get(key) || 0, cap, cfg.simplify);
        if (!s) { full.push(u.name); units.push(u.p); continue; } // no simplification stays on the surface: full detail
        tolStart.set(key, Math.max(tolStart.get(key) || 0, Math.min(s.tol, cap)));
        if (s.tris > target * 1.25) capped.push([u.name, s.tris - target]);
        units.push(transfer(u.p, u, s.positions, s.indices));
      }
      if (!units.length) return; // every solid of this part was dropped
      parts.push({ ...(src[k].length === 1 ? units[0] : concatSolids(p, units)), name: p.name, lod: L.level }); // (a one-solid part keeps the part's name, not the solid's)
    });
    if (who.length) {
      // (the person makes up for what the solids kept, down to half its own share)
      const share = totalTris(who) * L.ratio, goal = Math.max(share / 2, totalTris(built.parts) * L.ratio - totalTris(parts)), r = makePerson(state, built, who, goal, L.level);
      parts.push(...r.parts);
      if (r.dropped.length) notes.push(`the person has no ${list(r.dropped)} at this distance`);
      if (r.tris > goal * 1.25) notes.push(`the person has ${r.tris} tris, not ${Math.round(goal)}: the fewest these clothes, hair and accessories come in`);
    }
    parts.push(...webLevel(built.parts, L.ratio, L.level));
    // parts the error cap kept denser than the ratio: say so when they add up to a noticeable share of the level
    const extra = capped.reduce((a, c) => a + c[1], 0), want = Math.round(totalTris(built.parts) * L.ratio);
    if (extra > want * 0.15) notes.push(`${capped.map((c) => c[0]).join(', ')} kept ~${extra} tris above the ratio to stay within ${(cap * 1000).toFixed(0)} mm of the full mesh`);
    if (full.length) notes.push(`${full.length} part${full.length > 1 ? 's' : ''} kept at full detail: no simplification stays within ${(cap * 1000).toFixed(0)} mm without holes or flipped faces (${list(full)})`);
    if (dropped.length) notes.push(`dropped ${dropped.length} small solid${dropped.length > 1 ? 's' : ''} under ${fmtM(dropSize)} (${list(dropped)})`);
    const dev = deviation(built, parts);
    out.push({ level: L.level, ratio: r4(L.ratio), tris: totalTris(parts), parts, dev, ms: Date.now() - t0, ...(dropped.length ? { dropped } : {}), ...(notes.length ? { notes } : {}) });
  }
  for (const us of src0 || []) for (const u of us) u.m?.delete();
  built._lods = { key, levels: out };
  return out;
}
// A game level (GAME_LEVELS): every unit (a flesh part, one solid) simplified as far as an ABSOLUTE error allows, the
// error capped at a share of the unit's thinnest piece; small units dropped. Simplification is the same checked
// manifold edge collapse as the ratio levels (fits(): surface samples both ways, no holes, no flipped faces), so
// 'error' is a measured bound, not a tolerance.
function makeGameLevel(state, built, src, L, cfg, kept, who = []) {
  const G = L.game, t0 = Date.now(), parts = [], dropped = [], full = [], thinCapped = [], notes = [];
  const own = new Set([...who, ...built.parts.filter((p) => p.web)]);
  built.parts.forEach((p, k) => {
    if (own.has(p)) return;
    const units = [];
    for (const u of src[k]) {
      if (G.dropBelow && u.diag < G.dropBelow && !kept(u.name, p.name, p.bone) && !u.glows) { dropped.push(u.name); continue; }
      if (G.keepBills && (BILL.test(u.name) || BILL.test(p.name))) { units.push(u.p); continue; }
      // (a ratio is where the simplifier STOPS, as in slim.mjs: so a 'far' level at a quarter of the triangles can come
      // out denser than a 'lite' one that went down to its error: a game level never keeps more of a part than the
      // game level before it did, which is within this level's larger error anyway)
      const n = triCount(u.p), target = G.ratio ? Math.max(12, Math.round(n * G.ratio)) : 12;
      const take = (q) => { const r = u.prevGame && triCount(u.prevGame) < triCount(q) ? u.prevGame : q; u.prevGame = r; units.push(r); };
      if (n <= target) { take(u.p); continue; }
      if (!u.m) { notes.push(unitNote(u, p)); take(u.p); continue; }
      u.thin ??= thinnest(u.p);
      const cap = Math.min(G.error, G.thin * u.thin);
      if (cap < G.error) thinCapped.push(u.name);
      const s = cap > 0 ? simplifyTo(u, target, 0, cap, cfg.simplify) : null;
      if (!s) { full.push(u.name); take(u.p); continue; }
      take(transfer(u.p, u, s.positions, s.indices));
    }
    if (!units.length) return;
    parts.push({ ...(src[k].length === 1 ? units[0] : concatSolids(p, units)), name: p.name, lod: L.level });
  });
  parts.push(...webLevel(built.parts, G.ratio || 0.5, L.level));
  if (who.length) { // the plainest person whose surface stays within the error
    const n = totalTris(who), tries = [0.5, 0.35, 0.25, 0.16, 0.1, 0.06].filter((r) => r >= (G.ratio || 0)), whole = { ...built, parts: who };
    let best = null; for (let lo = 0, hi = tries.length - 1; lo <= hi;) { const mid = (lo + hi) >> 1, r = makePerson(state, built, who, n * tries[mid], L.level); if (deviation({ ...whole, parts: who.filter((p) => !r.dropped.includes(p.name)) }, r.parts).max <= G.error) { best = r; lo = mid + 1; } else hi = mid - 1; }
    if (best) { parts.push(...best.parts); if (best.dropped.length) notes.push(`the person has no ${list(best.dropped)} at this distance`); } else { parts.push(...who.map((p) => ({ ...p, lod: L.level }))); full.push('the person'); }
  }
  if (dropped.length) notes.push(`dropped ${dropped.length} part${dropped.length > 1 ? 's' : ''} under ${fmtM(G.dropBelow)} across (${list(dropped)})`);
  if (thinCapped.length) notes.push(`${thinCapped.length} thin part${thinCapped.length > 1 ? 's' : ''} simplified within ${Math.round(G.thin * 100)}% of their thinnest side instead of ${fmtM(G.error)} (${list(thinCapped)})`);
  if (full.length) notes.push(`${full.length} part${full.length > 1 ? 's' : ''} kept at full detail: no simplification stays within the error without holes or flipped faces (${list(full)})`);
  // team tint: a material the game recolours per team must keep its area, or the far model loses its colours
  const isTint = tintTest(state), a0 = materialAreas(built), a1 = materialAreas({ materials: built.materials, parts });
  const tintLost = Object.keys(a0).filter((m) => isTint(m) && a0[m] > 0 && (a1[m] || 0) < a0[m] * 0.75).map((m) => ({ material: m, full: r4(a0[m]), level: r4(a1[m] || 0), kept: r4((a1[m] || 0) / a0[m]) }));
  const tris = totalTris(parts);
  return { level: L.level, game: G.name, error: G.error, ratio: r4(tris / Math.max(1, totalTris(built.parts))), tris, parts, dev: deviation(built, parts), ms: Date.now() - t0, ...(dropped.length ? { dropped } : {}), ...(tintLost.length ? { tintLost } : {}), ...(notes.length ? { notes } : {}) };
}
// add_person at one level: the same person from the builder with fewer triangles. Everything else about it is LOD0's:
// each part keeps the full list of blend shapes in its order (a clip's weights fit every level), and the doc's own
// weight edits. -> {parts, tris, dropped}
function makePerson(state, built, who, goal, level) {
  let raw = personAt(state, built, goal), n = totalTris(raw);
  if (n > goal * 1.08) { const again = personAt(state, built, Math.max(goal * 0.5, (goal * goal) / n)), m = totalTris(again); if (m < n) { raw = again; n = m; } }
  const by = new Map(raw.map((p) => [p.name, p])), parts = [], dropped = [];
  for (const p0 of who) {
    const q = by.get(p0.name); if (!q || !q.indices.length) { dropped.push(p0.name); continue; }
    const mine = new Map((q.morphs || []).map((m) => [m.name, m])), lost = (p0.morphs || []).some((m) => !mine.has(m.name)), out = { ...q, lod: level };
    delete out.dense; delete out.target; delete out.morphs;
    if (lost || state.weightEdits?.length) {
      const src = { ...p0, indices: Uint32Array.from(p0.indices) }, t = transfer(src, { bvh: bvhFor(src.positions, src.indices) }, q.positions, q.indices);
      if (state.weightEdits?.length) { out.joints = t.joints; out.weights = t.weights; }
      for (const m of t.morphs || []) if (!mine.has(m.name)) mine.set(m.name, m);
    }
    if (p0.morphs?.length) out.morphs = p0.morphs.map((m) => mine.get(m.name));
    parts.push(out);
  }
  return { parts, tris: totalTris(parts), dropped };
}
// Thinnest side of a unit (gearfall slim.mjs): per connected piece (welded by position), its extent along its
// principal axes and the model axes; the smallest over pieces of 4+ vertices.
function eigenvectors3(m) {
  const a = m.map((r) => r.slice()), v = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  for (let sweep = 0; sweep < 24; sweep++) for (const [p, q] of [[0, 1], [0, 2], [1, 2]]) {
    if (Math.abs(a[p][q]) < 1e-15) continue;
    const th = (a[q][q] - a[p][p]) / (2 * a[p][q]), t = (th >= 0 ? 1 : -1) / (Math.abs(th) + Math.sqrt(th * th + 1));
    const c = 1 / Math.sqrt(t * t + 1), s = t * c;
    for (let k = 0; k < 3; k++) { const x = a[k][p], y = a[k][q]; a[k][p] = c * x - s * y; a[k][q] = s * x + c * y; }
    for (let k = 0; k < 3; k++) { const x = a[p][k], y = a[q][k]; a[p][k] = c * x - s * y; a[q][k] = s * x + c * y; }
    for (let k = 0; k < 3; k++) { const x = v[k][p], y = v[k][q]; v[k][p] = c * x - s * y; v[k][q] = s * x + c * y; }
  }
  return [0, 1, 2].map((j) => [v[0][j], v[1][j], v[2][j]]);
}
export function thinnest(p) {
  const P = p.positions, key = new Map(), id = new Int32Array(P.length / 3), wp = [];
  for (let v = 0; v < id.length; v++) {
    const k = `${Math.round(P[v * 3] * 1e5)},${Math.round(P[v * 3 + 1] * 1e5)},${Math.round(P[v * 3 + 2] * 1e5)}`;
    let j = key.get(k); if (j == null) { j = wp.length / 3; key.set(k, j); wp.push(P[v * 3], P[v * 3 + 1], P[v * 3 + 2]); }
    id[v] = j;
  }
  const n = wp.length / 3, parent = Int32Array.from({ length: n }, (_, i) => i);
  const find = (x) => { while (parent[x] !== x) x = parent[x] = parent[parent[x]]; return x; };
  for (let i = 0; i < p.indices.length; i += 3) { const a = find(id[p.indices[i]]); parent[find(id[p.indices[i + 1]])] = a; parent[find(id[p.indices[i + 2]])] = a; }
  const groups = new Map();
  for (let v = 0; v < n; v++) { const r = find(v); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(v); }
  let thin = Infinity;
  for (const vs of groups.values()) {
    if (vs.length < 4) continue;
    const mu = [0, 0, 0];
    for (const v of vs) for (let k = 0; k < 3; k++) mu[k] += wp[v * 3 + k] / vs.length;
    const C = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
    for (const v of vs) for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) C[i][j] += (wp[v * 3 + i] - mu[i]) * (wp[v * 3 + j] - mu[j]);
    for (const d of [...eigenvectors3(C), [1, 0, 0], [0, 1, 0], [0, 0, 1]]) {
      let lo = Infinity, hi = -Infinity;
      for (const v of vs) { const x = wp[v * 3] * d[0] + wp[v * 3 + 1] * d[1] + wp[v * 3 + 2] * d[2]; if (x < lo) lo = x; if (x > hi) hi = x; }
      thin = Math.min(thin, hi - lo);
    }
  }
  return thin;
}
const list = (a) => (a.length > 8 ? `${a.slice(0, 8).join(', ')} and ${a.length - 8} more` : a.join(', '));
const fmtM = (m) => (m >= 1 ? `${+m.toFixed(2)} m` : `${Math.round(m * 1000)} mm`);

// The units a part is simplified as: a flesh part whole; a solid part per solid it was merged from (build.js
// mergeByBone records them as pieces), each a closed shell. Edge-collapsing the merged mesh worked across overlapping
// boxes and tore walls out of buildings.
function units(W, p) {
  // (settings.mergeByMaterial merges rigid flesh with solids: each piece records its own kind)
  const ranges = (p.kind === 'solid' || p.pieces?.some((r) => r.kind)) && p.pieces?.length ? p.pieces : [{ name: p.name, v0: 0, nv: p.positions.length / 3, i0: 0, ni: p.indices.length }];
  return ranges.map((r) => {
    const sub = { ...p, name: r.name, ...(r.kind ? { kind: r.kind } : {}) };
    delete sub.pieces;
    if (ranges.length > 1 || r.nv !== p.positions.length / 3) {
      for (const [k, w] of Object.entries(WIDTHS)) if (p[k]) sub[k] = p[k].slice(r.v0 * w, (r.v0 + r.nv) * w);
      sub.indices = new Uint32Array(r.ni);
      for (let i = 0; i < r.ni; i++) sub.indices[i] = p.indices[r.i0 + i] - r.v0;
    } else sub.indices = Uint32Array.from(p.indices); // (its own copy: prepare()'s MeshBVH sorts the index in place, and the
    // build's part is shared: an export used to reorder the cached build's triangles, so every texture atlas unwrapped
    // after it - a paint template, an import's projection, the next GLB - came out laid out differently from one before it)
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < sub.positions.length; i++) { const c = i % 3; lo[c] = Math.min(lo[c], sub.positions[i]); hi[c] = Math.max(hi[c], sub.positions[i]); }
    const glows = !!sub.emis?.some((x) => x > 0) || !!sub.morphs?.length;
    return { ...prepare(W, sub), p: sub, name: r.name, solid: sub.kind === 'solid', size: Math.max(...hi.map((v, c) => v - lo[c])), diag: Math.hypot(...hi.map((v, c) => v - lo[c])), glows };
  });
}
const WIDTHS = { positions: 3, normals: 3, colors: 3, joints: 4, weights: 4, pbr: 2, emis: 3, mats: 1 };
export const LOD_PIECES = Symbol.for('rigforge.lodPieces');
// a solid part's surviving pieces back into one part (same attributes as build.js mergeByBone)
function concatSolids(p, us) {
  const nv = us.reduce((a, u) => a + u.positions.length / 3, 0), ni = us.reduce((a, u) => a + u.indices.length, 0);
  const o = { ...p, indices: new Uint32Array(ni) };
  delete o.pieces;
  for (const [k, w] of Object.entries(WIDTHS)) if (us[0][k]) o[k] = new us[0][k].constructor(nv * w);
  let v = 0, i = 0;
  const ranges = [];
  for (const u of us) {
    for (const [k, w] of Object.entries(WIDTHS)) if (o[k] && u[k]) o[k].set(u[k], v * w);
    for (let t = 0; t < u.indices.length; t++) o.indices[i + t] = u.indices[t] + v;
    ranges.push({ name: u.name, v0: v, nv: u.positions.length / 3, i0: i, ni: u.indices.length, ...(u.kind ? { kind: u.kind } : {}) });
    v += u.positions.length / 3; i += u.indices.length;
  }
  // the surviving pieces, for the LOD clash test (core/lod-clash.js: each a closed shell, as at LOD0). Under a symbol key:
  // spread copies it, but no export, JSON or key loop sees it, so the LOD GLBs stay as they were
  o[LOD_PIECES] = ranges;
  return o;
}

// ---- proxy level: a box per rigid bone (add_building's chunk volumes, roof prisms and huts when it has them), built
// as solids on the same bones, so it plays the same clips; export bakes the detailed model onto it (core/projbake.js).
export function proxyPrims(state, built) {
  const out = [], covered = new Set();
  for (const b of state.buildings || []) for (const x of b.proxy) { out.push(x); covered.add(x.bone); }
  // any other rigid bone: the box round its parts, fitted along the bone (head -> tail, the other two axes the
  // parts' own spread across it) when that box is smaller than the world-aligned one: a slanted 26 m leg segment is a
  // thin beam, not a 15 m deep slab (feedback: proxy LOD on a walker)
  const pts = new Map();
  for (const p of built.parts) {
    const bone = p.rigid && p.rigid !== 'segmented' ? p.rigid : null;
    if (!bone || covered.has(bone)) continue;
    if (!pts.has(bone)) pts.set(bone, []);
    pts.get(bone).push(p.positions);
  }
  const byName = new Map((built.bones || []).map((b) => [b.name, b]));
  for (const [bone, arrs] of pts) out.push({ bone, prim: fitBox(arrs, byName.get(bone)) });
  return out;
}
// the smaller of: the world-aligned box round the points, and the box along the bone
function fitBox(arrs, bone) {
  const each = (f) => { for (const P of arrs) for (let i = 0; i < P.length; i += 3) f(P[i], P[i + 1], P[i + 2]); };
  const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  each((x, y, z) => { const v = [x, y, z]; for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], v[k]); mx[k] = Math.max(mx[k], v[k]); } });
  const aabb = { kind: 'box', center: mn.map((v, k) => r4((v + mx[k]) / 2)), size: mn.map((v, k) => r4(Math.max(0.02, mx[k] - v))) };
  const vol = (s) => s[0] * s[1] * s[2];
  const d = bone ? new THREE.Vector3(...bone.tail).sub(new THREE.Vector3(...bone.head)) : null;
  if (!d || d.length() < 1e-6) return aabb;
  d.normalize();
  // across the bone: the main direction of the points projected on the plane normal to it (2x2 covariance)
  const ref = Math.abs(d.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
  const e1 = new THREE.Vector3().crossVectors(d, ref).normalize(), e2 = new THREE.Vector3().crossVectors(d, e1);
  let n = 0, m1 = 0, m2 = 0, c11 = 0, c12 = 0, c22 = 0;
  each((x, y, z) => { const a = x * e1.x + y * e1.y + z * e1.z, b = x * e2.x + y * e2.y + z * e2.z; n++; m1 += a; m2 += b; c11 += a * a; c12 += a * b; c22 += b * b; });
  m1 /= n; m2 /= n; c11 = c11 / n - m1 * m1; c12 = c12 / n - m1 * m2; c22 = c22 / n - m2 * m2;
  const th = 0.5 * Math.atan2(2 * c12, c11 - c22);
  const u = e1.clone().multiplyScalar(Math.cos(th)).addScaledVector(e2, Math.sin(th)), w = new THREE.Vector3().crossVectors(u, d); // [u, d, w] right-handed
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity], ax = [u, d, w];
  each((x, y, z) => { for (let k = 0; k < 3; k++) { const t = x * ax[k].x + y * ax[k].y + z * ax[k].z; lo[k] = Math.min(lo[k], t); hi[k] = Math.max(hi[k], t); } });
  const size = lo.map((v, k) => Math.max(0.02, hi[k] - v));
  if (vol(size) >= vol(aabb.size) * 0.98) return aabb; // (an axis-aligned bone gains nothing: keep the plain box)
  const c = new THREE.Vector3();
  for (let k = 0; k < 3; k++) c.addScaledVector(ax[k], (lo[k] + hi[k]) / 2);
  const e = new THREE.Euler().setFromRotationMatrix(new THREE.Matrix4().makeBasis(u, d, w), 'XYZ');
  return { kind: 'box', center: [c.x, c.y, c.z].map(r4), size: size.map(r4), rotation: [e.x, e.y, e.z].map((r) => r4((r * 180) / Math.PI)) };
}
// shape 'cards': per rigid bone, three crossed cards through the centre of its parts' box, one per axis, each a
// paper-thin box whose two big faces are kept (the rim is dropped after the build). A card much smaller than the
// largest (the edge-on card of a flat plate) is left out.
export function cardPrims(built) {
  const box = new Map();
  for (const p of built.parts) {
    const bone = p.rigid && p.rigid !== 'segmented' ? p.rigid : null;
    if (!bone) continue;
    const bb = box.get(bone) || { mn: [Infinity, Infinity, Infinity], mx: [-Infinity, -Infinity, -Infinity] };
    for (let i = 0; i < p.positions.length; i++) { const k = i % 3; bb.mn[k] = Math.min(bb.mn[k], p.positions[i]); bb.mx[k] = Math.max(bb.mx[k], p.positions[i]); }
    box.set(bone, bb);
  }
  const out = [];
  for (const [bone, bb] of box) {
    const sz = bb.mn.map((v, k) => Math.max(1e-3, bb.mx[k] - v)), c = bb.mn.map((v, k) => r4((v + bb.mx[k]) / 2));
    const area = [0, 1, 2].map((k) => sz[(k + 1) % 3] * sz[(k + 2) % 3]), big = Math.max(...area), thin = Math.max(1e-4, 0.002 * Math.max(...sz));
    for (let k = 0; k < 3; k++) if (area[k] >= 0.15 * big) out.push({ bone, axis: k, prim: { kind: 'box', center: c, size: sz.map((v, j) => (j === k ? thin : r4(v))) } });
  }
  return out;
}
// keep only the triangles of each card facing along its axis (its two big faces), and the vertices they use
function cardFaces(p, axisOf) {
  const P = p.positions, I = p.indices, keep = [];
  for (const pc of p.pieces || [{ name: p.name, i0: 0, ni: I.length }]) {
    const ax = axisOf.get(pc.name);
    for (let t = pc.i0; t < pc.i0 + pc.ni; t += 3) {
      const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
      const e1 = [P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]], e2 = [P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]];
      const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]], l = Math.hypot(...n) || 1;
      if (ax == null || Math.abs(n[ax]) / l > 0.9) keep.push(t);
    }
  }
  const nv = P.length / 3, map = new Int32Array(nv).fill(-1), used = [];
  const idx = new Uint32Array(keep.length * 3);
  keep.forEach((t, j) => { for (let c = 0; c < 3; c++) { const v = I[t + c]; if (map[v] < 0) { map[v] = used.length; used.push(v); } idx[j * 3 + c] = map[v]; } });
  const o = { ...p, indices: idx };
  delete o.pieces;
  for (const [k, a] of Object.entries(p)) {
    if (k === 'indices' || !ArrayBuffer.isView(a) || a.length % nv || a.length < nv) continue;
    const w = a.length / nv, b = new a.constructor(used.length * w);
    used.forEach((v, j) => { for (let x = 0; x < w; x++) b[j * w + x] = a[v * w + x]; });
    o[k] = b;
  }
  return o;
}
async function proxyLevel(state, built, L, cfg) {
  const t0 = Date.now();
  if (built.parts.some((p) => !p.rigid)) throw new Error('add_lods "proxy": every part must be rigid (solids on bones, rigid shapes); skinned flesh has no box to stand in for it');
  const cards = cfg.shape === 'cards', alpha = cards || !!cfg.alpha;
  const prims = cards ? cardPrims(built) : proxyPrims(state, built);
  const pstate = { ...state, shapes: [], morphs: [], weightEdits: [], sockets: [], lods: undefined, settings: { ...state.settings, mergeSolids: true },
    solids: prims.map((x, i) => ({ name: `proxy_${i}`, csg: { prim: x.prim }, color: '#ffffff', bone: x.bone })) };
  const b = await buildState(pstate);
  if (cards) { const axisOf = new Map(prims.map((x, i) => [`proxy_${i}`, x.axis])); b.parts = b.parts.map((p) => cardFaces(p, axisOf)); }
  const area = (p) => { let a = 0; const P = p.positions, I = p.indices; for (let t = 0; t < I.length; t += 3) { const e1 = [0, 1, 2].map((k) => P[I[t + 1] * 3 + k] - P[I[t] * 3 + k]), e2 = [0, 1, 2].map((k) => P[I[t + 2] * 3 + k] - P[I[t] * 3 + k]); a += 0.5 * hyp3(e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]); } return a; };
  // faces that touch another chunk (only seen once it breaks) share one interior texel instead of atlas space
  const boxes = b.parts.map((p) => { const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity]; for (let i = 0; i < p.positions.length; i++) { mn[i % 3] = Math.min(mn[i % 3], p.positions[i]); mx[i % 3] = Math.max(mx[i % 3], p.positions[i]); } return { mn, mx }; });
  for (const [pi, p] of b.parts.entries()) {
    const P = p.positions, I = p.indices, inner = new Uint8Array(I.length / 3);
    for (let t = 0; t < I.length; t += 3) {
      const c = [0, 1, 2].map((k) => (P[I[t] * 3 + k] + P[I[t + 1] * 3 + k] + P[I[t + 2] * 3 + k]) / 3);
      const n = p.normals ? [0, 1, 2].map((k) => p.normals[I[t] * 3 + k]) : [0, 0, 0];
      const q = c.map((v, k) => v + n[k] * 0.05);
      inner[t / 3] = !cards && boxes.some((bx, j) => j !== pi && q.every((v, k) => v > bx.mn[k] - 1e-3 && v < bx.mx[k] + 1e-3)) ? 1 : 0;
    }
    p.inner = inner;
  }
  const A = b.parts.reduce((s, p) => s + area({ ...p, indices: p.indices.filter((_, i) => !p.inner[Math.floor(i / 3)]) }), 0), texels = cfg.texels ?? 6;
  // texture: enough for texels/m at ~55% atlas coverage, a power of two in [minSize, maxSize]
  const want = Math.sqrt((A * texels * texels) / 0.55);
  const size = cfg.size || Math.min(cfg.maxSize ?? 1024, Math.max(cfg.minSize ?? 64, 2 ** Math.ceil(Math.log2(Math.max(1, want)))));
  const parts = b.parts.map((p) => ({ ...p, colors: new Float32Array(p.colors.length).fill(1), proxy: { size, depth: cfg.depth ?? 1.6, samples: cfg.samples ?? 4, orm: !!cfg.orm, alpha, src: built.parts }, lod: L.level }));
  // deviation: LOD0 surface points to the proxy surface
  const g = new THREE.BufferGeometry(), np = parts.reduce((s, p) => s + p.positions.length, 0), pos = new Float32Array(np), idx = [];
  let o = 0; for (const p of parts) { pos.set(p.positions, o); for (const i of p.indices) idx.push(i + o / 3); o += p.positions.length; }
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setIndex(idx);
  const bvh = new MeshBVH(g), q = new THREE.Vector3(), hit = {}, ds = [];
  let worst = { d: -1 };
  for (const p0 of built.parts) { const n = p0.positions.length / 3, step = Math.max(1, Math.floor(n / 1500)); for (let i = 0; i < n; i += step) { q.fromArray(p0.positions, i * 3); bvh.closestPointToPoint(q, hit); ds.push(hit.distance); if (hit.distance > worst.d) worst = { d: hit.distance, part: p0.name }; } }
  ds.sort((a, c) => a - c);
  const tris = totalTris(parts);
  built._proxyRatio = tris / totalTris(built.parts);
  return { level: L.level, proxy: true, ...(cards ? { shape: 'cards' } : {}), ...(alpha ? { alpha: true } : {}), ratio: r4(built._proxyRatio), tris, parts, texture: size, dev: { max: r4(worst.d), p95: r4(ds[Math.floor(ds.length * 0.95)] || 0), worstPart: worst.part }, ms: Date.now() - t0 };
}

// why a unit stays at full detail: a mark (an open patch lifted off its part) says so, so it does not read as if the
// part it sits on had stopped simplifying ("mark_stripe: not watertight" was taken to mean the body)
const unitNote = (u, p) => (p.decal ? `${u.name}: a mark (an open patch on '${p.decal}', which simplifies as usual) is kept at full detail` : `${u.name}: ${u.why}; kept at full detail`);
// LOD0 part -> manifold (solids are unwelded for flat shading: weld by position first) + a BVH for attribute lookup
function prepare(W, p) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(p.positions, 3));
  g.setIndex(new THREE.BufferAttribute(p.indices, 1));
  const bvh = new MeshBVH(g);
  let vp = p.positions, tv = p.indices;
  if (p.kind === 'solid') {
    const key = new Map(), pos = [], idx = new Uint32Array(p.indices.length);
    for (let i = 0; i < p.indices.length; i++) {
      const v = p.indices[i], k = `${p.positions[v * 3]},${p.positions[v * 3 + 1]},${p.positions[v * 3 + 2]}`;
      let j = key.get(k);
      if (j == null) { j = pos.length / 3; key.set(k, j); pos.push(p.positions[v * 3], p.positions[v * 3 + 1], p.positions[v * 3 + 2]); }
      idx[i] = j;
    }
    vp = Float32Array.from(pos); tv = idx;
  }
  let m = null, why = null;
  try {
    const mesh = new W.Mesh({ numProp: 3, vertProperties: Float32Array.from(vp), triVerts: Uint32Array.from(tv) });
    mesh.merge();
    m = new W.Manifold(mesh);
    if (m.status && m.status() !== 'NoError' && m.status() !== 0) { why = `not watertight (${m.status()})`; m.delete(); m = null; }
  } catch (e) { why = `not watertight (${e.message || e})`; m = null; }
  return { m, why, bvh, g };
}

// Simplify one unit (a flesh part, or one solid) to a triangle budget without straying more than `cap` from it.
// manifold's tolerance is not an error bound (a thin antenna's rings collapse to a line and the antenna vanishes: 157
// mm off at a 17 mm tolerance), so: walk the tolerance up collecting the improving candidates (simplify is not
// monotonic, see build.js), then binary-search them for the smallest one that passes fits(). null = none does.
function simplifyTo(u, target, tol0, cap, mode = 'best') {
  const q = mode === 'manifold' ? null : simplifyQuadric(u, target, cap);
  if (mode === 'quadric' && q) return q;
  const m = simplifyManifold(u, target, tol0, cap);
  if (!q || !m) return q || m;
  // best: both stayed within the cap. Both on budget (at most 10% over the target): the closer one to the full mesh
  // (manifold often lands well under the target in one jump, and losing more triangles than asked is no virtue);
  // otherwise the one nearer the budget
  const on = (x) => x.tris <= target * 1.1;
  if (on(q) && on(m)) return q.dev <= m.dev ? q : m;
  return q.tris <= m.tris ? q : m;
}
// Quadric edge collapse (simplifyPaper) on the welded watertight unit: ONE run down to the target, keeping a copy at
// every 10% step on the way; then the same bisection as below for the coarsest copy that passes fits(). The welded
// mesh is kept on the unit for the next level.
function simplifyQuadric(u, target, cap) {
  if (!u.welded) { const g = u.m.getMesh(), np = g.numProp, P = new Float64Array(g.vertProperties.length / np * 3); for (let i = 0; i < P.length / 3; i++) for (let c = 0; c < 3; c++) P[i * 3 + c] = g.vertProperties[i * np + c]; u.welded = { P, I: Uint32Array.from(g.triVerts) }; }
  const n = u.welded.I.length / 3, full = triCount(u.p);
  if (n <= target) return null;
  const stops = []; for (let k = target * 1.1; k < n * 0.97; k *= 1.1) stops.push(Math.round(k));
  const r = simplifyPaper(u.welded.P, u.welded.I, target, { stops });
  const cands = [...r.snaps, { tris: r.I.length / 3, P: r.P, I: r.I }].filter((c, i, a) => c.tris < full && (!i || c.tris < a[i - 1].tris)); // fewer triangles down the list
  const ok = (i) => { const c = cands[i], positions = Float32Array.from(c.P), f = fits(u, positions, c.I, cap); return f.ok ? { positions, indices: c.I, tris: c.tris, tol: 0, dev: f.dev, simplify: 'quadric' } : null; };
  if (!cands.length) return null;
  let lo = -1, hi = cands.length - 1, pick = null;
  const last = ok(hi);
  if (last) return last;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1, c = ok(mid); if (c) { lo = mid; pick = c; } else hi = mid; }
  return pick;
}
function simplifyManifold(u, target, tol0, cap) {
  const m = u.m, bb = m.boundingBox(), diag = hyp3(bb.max[0] - bb.min[0], bb.max[1] - bb.min[1], bb.max[2] - bb.min[2]);
  let tol = Math.max(tol0, diag * 2e-4), stale = 0, bestN = Infinity;
  const cands = []; // {tol, n} with n decreasing
  for (let guard = 0; guard < 60; guard++) {
    const s = m.simplify(tol), n = s.numTri();
    s.delete();
    // (no change yet = tolerance still below the mesh's detail: keep growing; MORE triangles = past the turn)
    if (n < bestN && n >= 4) { cands.push({ tol, n }); bestN = n; stale = 0; } else if (n > bestN) stale++;
    if (bestN <= target || stale >= 6 || tol > cap * 8) break;
    tol *= 1.3;
  }
  const fetch = (t) => {
    const s = m.simplify(t), mesh = s.getMesh(), np = mesh.numProp;
    const positions = new Float32Array(mesh.vertProperties.length / np * 3);
    for (let i = 0; i < positions.length / 3; i++) for (let c = 0; c < 3; c++) positions[i * 3 + c] = mesh.vertProperties[i * np + c];
    const indices = Uint32Array.from(mesh.triVerts);
    s.delete();
    return { positions, indices, tris: indices.length / 3, tol: t };
  };
  if (!cands.length) return null;
  // largest index that passes (the error grows with tolerance, near enough for a bisection)
  let lo = -1, hi = cands.length - 1, pick = null;
  const ok = (i) => { const c = fetch(cands[i].tol); if (c.tris >= triCount(u.p)) return null; const f = fits(u, c.positions, c.indices, cap); c.dev = f.dev; return f.ok ? c : null; };
  const last = ok(hi);
  if (last) return last;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1, c = ok(mid); if (c) { lo = mid; pick = c; } else hi = mid; }
  return pick;
}

// ---- the check a candidate must pass. Measured on SURFACE samples both ways, not just LOD0's vertices: a wall whose
// corners survive while its face is gone or turned inside out measured ~0 from the vertices (wc_district_c: 64 mm
// reported, a 2.3 m hole and triangles bridging 5.5 m off the building in fact).
//   1. LOD0 surface samples + vertices -> candidate: holes, lost features   (<= cap)
//   2. candidate surface samples -> LOD0: triangles bridging gaps, slivers  (<= cap)
//   3. candidate faces facing against the LOD0 face they lie on: folded / inside-out faces, which a game culls and
//      shows as missing                                                     (<= 0.5% of the area)
const FLIP_MAX = 0.005;
// deterministic area-weighted samples on a mesh: [x,y,z,...] and the triangle each lies on
function surfaceSamples(positions, indices, n, seed = 1) {
  const nt = indices.length / 3, cum = new Float64Array(nt);
  let s = 0;
  for (let t = 0; t < nt; t++) { s += triArea(positions, indices, t); cum[t] = s; }
  const P = new Float32Array(n * 3), T = new Uint32Array(n);
  let r = seed >>> 0 || 1; const rnd = () => ((r = (Math.imul(r, 1664525) + 1013904223) >>> 0) / 4294967296);
  for (let k = 0; k < n && s > 0; k++) {
    const x = ((k + rnd()) / n) * s; let a = 0, b = nt - 1;
    while (a < b) { const mid = (a + b) >> 1; if (cum[mid] < x) a = mid + 1; else b = mid; }
    let u = rnd(), v = rnd(); if (u + v > 1) { u = 1 - u; v = 1 - v; }
    const i0 = indices[a * 3] * 3, i1 = indices[a * 3 + 1] * 3, i2 = indices[a * 3 + 2] * 3;
    for (let c = 0; c < 3; c++) P[k * 3 + c] = positions[i0 + c] + (positions[i1 + c] - positions[i0 + c]) * u + (positions[i2 + c] - positions[i0 + c]) * v;
    T[k] = a;
  }
  return { P, T, area: s };
}
function triArea(P, I, t) {
  const a = I[t * 3] * 3, b = I[t * 3 + 1] * 3, c = I[t * 3 + 2] * 3;
  const e1 = [P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]], e2 = [P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]];
  return 0.5 * hyp3(e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]);
}
function triNormal(P, I, t, out) {
  const a = I[t * 3] * 3, b = I[t * 3 + 1] * 3, c = I[t * 3 + 2] * 3;
  const e1 = [P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]], e2 = [P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]];
  out[0] = e1[1] * e2[2] - e1[2] * e2[1]; out[1] = e1[2] * e2[0] - e1[0] * e2[2]; out[2] = e1[0] * e2[1] - e1[1] * e2[0];
  const l = hyp3(out[0], out[1], out[2]) || 1; out[0] /= l; out[1] /= l; out[2] /= l;
  return out;
}
const bvhFor = (positions, indices) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(positions, 3)); g.setIndex(new THREE.BufferAttribute(indices, 1)); return new MeshBVH(g); };
// the reference points of a unit (LOD0 surface samples + its vertices), made once
function refPoints(u) {
  if (u.ref) return u.ref;
  const p = u.p, nt = triCount(p), n = Math.min(2000, Math.max(64, nt * 6)), s = surfaceSamples(p.positions, p.indices, n, nt + 7);
  const nv = p.positions.length / 3, step = Math.max(1, Math.floor(nv / 1500)), V = [];
  for (let i = 0; i < nv; i += step) V.push(p.positions[i * 3], p.positions[i * 3 + 1], p.positions[i * 3 + 2]);
  const P = new Float32Array(s.P.length + V.length); P.set(s.P); P.set(V, s.P.length);
  return (u.ref = P);
}
function fits(u, positions, indices, cap) {
  const q = new THREE.Vector3(), hit = {}, ref = refPoints(u), cand = bvhFor(positions, indices);
  let dev = 0;
  for (let i = 0; i < ref.length; i += 3) { cand.closestPointToPoint(q.set(ref[i], ref[i + 1], ref[i + 2]), hit); if (hit.distance > dev) dev = hit.distance; if (dev > cap) return { ok: false, dev }; }
  const nt = indices.length / 3, s = surfaceSamples(positions, indices, Math.min(2000, Math.max(64, nt * 8)), nt + 3);
  const n0 = [0, 0, 0], n1 = [0, 0, 0], n = s.T.length;
  let flipped = 0;
  for (let k = 0; k < n; k++) {
    u.bvh.closestPointToPoint(q.set(s.P[k * 3], s.P[k * 3 + 1], s.P[k * 3 + 2]), hit);
    if (hit.distance > dev) dev = hit.distance;
    if (dev > cap) return { ok: false, dev };
    triNormal(positions, indices, s.T[k], n1);
    if (againstAll(u.bvh, u.p.positions, u.p.indices, q, hit, n1, n0)) flipped++;
  }
  return { ok: flipped <= n * FLIP_MAX, dev, flipped: flipped / n };
}
// true when every LOD0 face at the closest distance (ties: boxes touching face to face, a slab's two sides) faces
// against n1. The closest face alone mislabels a face lying where two LOD0 faces meet back to back.
const _tri = new THREE.Vector3(), _tn = new THREE.Vector3();
function againstAll(bvh, P, I, q, hit, n1, n0) {
  triNormal(P, I, hit.faceIndex, n0);
  if (n0[0] * n1[0] + n0[1] * n1[1] + n0[2] * n1[2] >= -0.2) return false;
  const r = hit.distance + Math.max(1e-4, hit.distance * 0.05);
  let agree = false;
  bvh.shapecast({
    intersectsBounds: (box) => box.distanceToPoint(q) <= r,
    intersectsTriangle: (tri) => {
      if (tri.closestPointToPoint(q, _tri).distanceTo(q) > r) return false;
      tri.getNormal(_tn);
      if (_tn.x * n1[0] + _tn.y * n1[1] + _tn.z * n1[2] >= -0.2) { agree = true; return true; }
      return false;
    },
  });
  return !agree;
}

// attributes from the closest point on LOD0 (barycentric); rigid parts keep one bone per vertex
function transfer(p, src, positions, indices) {
  const nv = positions.length / 3, tri = new THREE.Triangle(), bc = new THREE.Vector3(), q = new THREE.Vector3(), hit = {};
  const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3();
  const out = { ...p, positions, indices };
  const lerp3 = (arr, w, a, b, c, i, dst) => { for (let k = 0; k < w; k++) dst[i * w + k] = arr[a * w + k] * bc.x + arr[b * w + k] * bc.y + arr[c * w + k] * bc.z; };
  const blend = { colors: 3, pbr: 2, emis: 3, normals: 3, edge: 1 }; // (edge: a real person's seams and hairline)
  for (const k of Object.keys(blend)) if (p[k]) out[k] = new p[k].constructor(nv * blend[k]);
  if (p.mats) out.mats = new p.mats.constructor(nv);
  if (p.joints) { out.joints = new p.joints.constructor(nv * 4); out.weights = new p.weights.constructor(nv * 4); }
  const morphs = (p.morphs || []).map((m) => ({ ...m, dp: new Float32Array(nv * 3), dn: new Float32Array(nv * 3) }));
  for (let i = 0; i < nv; i++) {
    q.set(positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]);
    src.bvh.closestPointToPoint(q, hit);
    const f = hit.faceIndex, a = p.indices[f * 3], b = p.indices[f * 3 + 1], c = p.indices[f * 3 + 2];
    A.fromArray(p.positions, a * 3); B.fromArray(p.positions, b * 3); C.fromArray(p.positions, c * 3);
    tri.set(A, B, C).getBarycoord(hit.point, bc);
    if (!Number.isFinite(bc.x)) bc.set(1, 0, 0); // degenerate triangle
    for (const [k, w] of Object.entries(blend)) if (p[k]) lerp3(p[k], w, a, b, c, i, out[k]);
    const near = bc.x >= bc.y && bc.x >= bc.z ? a : bc.y >= bc.z ? b : c;
    if (p.mats) out.mats[i] = p.mats[near];
    if (p.joints) {
      if (p.rigid) { for (let k = 0; k < 4; k++) { out.joints[i * 4 + k] = p.joints[near * 4 + k]; out.weights[i * 4 + k] = p.weights[near * 4 + k]; } }
      else {
        const acc = new Map();
        for (const [v, s] of [[a, bc.x], [b, bc.y], [c, bc.z]]) for (let k = 0; k < 4; k++) { const w = p.weights[v * 4 + k] * s; if (w > 0) acc.set(p.joints[v * 4 + k], (acc.get(p.joints[v * 4 + k]) || 0) + w); }
        const top = [...acc].sort((x, y) => y[1] - x[1]).slice(0, 4), sum = top.reduce((s, x) => s + x[1], 0) || 1;
        top.forEach(([j, w], k) => { out.joints[i * 4 + k] = j; out.weights[i * 4 + k] = w / sum; });
        if (!top.length) { out.joints[i * 4] = p.joints[near * 4]; out.weights[i * 4] = 1; }
      }
    }
    for (let m = 0; m < morphs.length; m++) { lerp3(p.morphs[m].dp, 3, a, b, c, i, morphs[m].dp); lerp3(p.morphs[m].dn, 3, a, b, c, i, morphs[m].dn); }
  }
  if (out.normals) for (let i = 0; i < nv; i++) { const x = out.normals[i * 3], y = out.normals[i * 3 + 1], z = out.normals[i * 3 + 2], l = hyp3(x, y, z) || 1; out.normals[i * 3] = x / l; out.normals[i * 3 + 1] = y / l; out.normals[i * 3 + 2] = z / l; }
  if (morphs.length) out.morphs = morphs;
  delete out.dense; delete out.target; delete out.owner; delete out.near; delete out.welded;
  return p.kind === 'solid' ? unweldFlat(out) : out;
}
// solids are flat-shaded: one vertex per triangle corner, face normals
function unweldFlat(part) {
  const I = part.indices, n = I.length, out = { ...part, indices: new Uint32Array(n) };
  for (const [k, w] of Object.entries({ positions: 3, colors: 3, joints: 4, weights: 4, pbr: 2, emis: 3, mats: 1 })) {
    if (!part[k]) continue;
    const src = part[k], dst = new src.constructor(n * w);
    for (let i = 0; i < n; i++) for (let c = 0; c < w; c++) dst[i * w + c] = src[I[i] * w + c];
    out[k] = dst;
  }
  for (let i = 0; i < n; i++) out.indices[i] = i;
  out.normals = vertexNormals(out.positions, out.indices);
  if (part.morphs) out.morphs = part.morphs.map((m) => { const dp = new Float32Array(n * 3), dn = new Float32Array(n * 3); for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) { dp[i * 3 + c] = m.dp[I[i] * 3 + c]; dn[i * 3 + c] = m.dn[I[i] * 3 + c]; } return { ...m, dp, dn }; });
  return out;
}

// How far a level strays from LOD0, over the whole model (so dropped solids count): surface samples + vertices of
// LOD0 to the level (holes, dropped and lost features) and the level's surface samples back to LOD0 (bridging
// triangles), max / 95th percentile, where the worst spot is (part, bone), and the share of the level's area whose
// faces point against the LOD0 face they lie on (flipped: shows as missing in a game).
function deviation(built, parts) {
  const merge = (ps) => {
    const nv = ps.reduce((a, p) => a + p.positions.length / 3, 0), ni = ps.reduce((a, p) => a + p.indices.length, 0);
    const P = new Float32Array(nv * 3), I = new Uint32Array(ni), owner = new Uint32Array(nv), base = [];
    let v = 0, i = 0;
    // (owner per VERTEX: MeshBVH reorders the index buffer in place, vertices stay put)
    ps.forEach((p, k) => { P.set(p.positions, v * 3); for (let t = 0; t < p.indices.length; t++) I[i + t] = p.indices[t] + v; base.push(v); owner.fill(k, v, v + p.positions.length / 3); v += p.positions.length / 3; i += p.indices.length; });
    return { P, I, owner, base };
  };
  if (!parts.length) return { max: 0, p95: 0 };
  const A = merge(built.parts), B = merge(parts), bvA = bvhFor(A.P, A.I), bvB = bvhFor(B.P, B.I);
  const boneOf = (ps, M, t) => { const v = M.I[t * 3], k = M.owner[v], p = ps[k], li = v - M.base[k]; if (!p.joints) return null; let j = -1, w = 0; for (let s = 0; s < 4; s++) if (p.weights[li * 4 + s] > w) { w = p.weights[li * 4 + s]; j = p.joints[li * 4 + s]; } return j >= 0 ? built.bones[j]?.name : null; };
  const q = new THREE.Vector3(), hit = {}, ds = [];
  let worst = { d: -1 };
  // LOD0 -> level
  const sa = surfaceSamples(A.P, A.I, 8000, 11);
  const nvA = A.P.length / 3, step = Math.max(1, Math.floor(nvA / 6000));
  const probe = (x, y, z, t) => { bvB.closestPointToPoint(q.set(x, y, z), hit); ds.push(hit.distance); if (hit.distance > worst.d) worst = { d: hit.distance, from: 'A', t, at: [x, y, z] }; };
  for (let k = 0; k < sa.T.length; k++) probe(sa.P[k * 3], sa.P[k * 3 + 1], sa.P[k * 3 + 2], sa.T[k]);
  for (let i = 0; i < nvA; i += step) { bvA.closestPointToPoint(q.set(A.P[i * 3], A.P[i * 3 + 1], A.P[i * 3 + 2]), hit); probe(A.P[i * 3], A.P[i * 3 + 1], A.P[i * 3 + 2], hit.faceIndex); }
  // level -> LOD0, and flipped faces. Flips are judged against the SAME part at LOD0 (parts that run into each other,
  // a hose into a body, would otherwise offer the inside of the other part as the nearest face)
  const sb = surfaceSamples(B.P, B.I, 8000, 13), n0 = [0, 0, 0], n1 = [0, 0, 0], own = new Map(), hit2 = {};
  const ownOf = (name) => {
    if (!own.has(name)) { const p = built.parts.find((x) => x.name === name); own.set(name, p ? { p, bvh: bvhFor(p.positions, Uint32Array.from(p.indices)) } : null); }
    return own.get(name);
  };
  let flipped = 0;
  for (let k = 0; k < sb.T.length; k++) {
    const x = sb.P[k * 3], y = sb.P[k * 3 + 1], z = sb.P[k * 3 + 2];
    bvA.closestPointToPoint(q.set(x, y, z), hit); ds.push(hit.distance);
    if (hit.distance > worst.d) worst = { d: hit.distance, from: 'B', t: sb.T[k], at: [x, y, z] };
    const who = parts[B.owner[B.I[sb.T[k] * 3]]]; if (who.person) continue; // (built, not simplified: nothing can fold, and a lining lies 1.5 mm behind its cloth)
    const o = ownOf(who.name);
    if (!o) continue;
    triNormal(B.P, B.I, sb.T[k], n1);
    o.bvh.closestPointToPoint(q, hit2);
    if (againstAll(o.bvh, o.p.positions, o.bvh.geometry.index.array, q, hit2, n1, n0)) flipped++;
  }
  ds.sort((a, b) => a - b);
  const [ps, M] = worst.from === 'A' ? [built.parts, A] : [parts, B], wp = ps[M.owner[M.I[worst.t * 3]]];
  return { max: r4(worst.d), p95: r4(ds[Math.floor(ds.length * 0.95)]), worstBone: boneOf(ps, M, worst.t), worstPart: wp?.name, worstAt: worst.at.map(r4), flipped: r4(flipped / Math.max(1, sb.T.length)) };
}

// MSFT_lod: the LOD0 holder node lists the level holders (which hang outside the scene, so a loader that ignores the
// extension shows LOD0 only), with MSFT_screencoverage in its extras. Patched into the written GLB's JSON chunk.
export function patchLods(glb, { lod0, levels, coverage }) {
  const buf = Buffer.from(glb), jsonLen = buf.readUInt32LE(12), json = JSON.parse(buf.toString('utf8', 20, 20 + jsonLen).replace(/\s+$/, ''));
  const rest = buf.subarray(20 + jsonLen);
  const at = (n) => json.nodes.findIndex((x) => x.name === n);
  const i0 = at(lod0), ids = levels.map(at);
  if (i0 < 0 || ids.some((i) => i < 0)) throw new Error(`MSFT_lod: holder nodes missing (${lod0}, ${levels.join(', ')})`);
  const n = json.nodes[i0];
  n.extensions = { ...(n.extensions || {}), MSFT_lod: { ids } };
  n.extras = { ...(n.extras || {}), MSFT_screencoverage: coverage };
  json.extensionsUsed = [...new Set([...(json.extensionsUsed || []), 'MSFT_lod'])];
  let js = Buffer.from(JSON.stringify(json), 'utf8');
  if (js.length % 4) js = Buffer.concat([js, Buffer.alloc(4 - (js.length % 4), 0x20)]);
  const head = Buffer.alloc(20);
  head.write('glTF', 0, 'ascii'); head.writeUInt32LE(2, 4); head.writeUInt32LE(20 + js.length + rest.length, 8);
  head.writeUInt32LE(js.length, 12); head.write('JSON', 16, 'ascii');
  return new Uint8Array(Buffer.concat([head, js, rest]));
}
