// Surface materials (PBR): metal 0..1, rough 0..1, optional glow (emissive colour x strength).
// A shape or solid picks one with `material` (a preset below or a name from add_material) and can override any field
// with `metal`, `rough`, `emissive` (a colour, or 'self' = its own colour) and `glow` (emissive strength).
// Colour stays separate (`color`): materials say what the surface is made of, not what colour it is.
// (No import of ops.js: ops.js imports this file, so parseColor is passed in to avoid a module cycle.)

// density (kg/m^3) is for physics masses (add_colliders). Worn/covering surfaces (skin, cloth, leather, fur) count as
// the body under them. Metals are the EFFECTIVE density of a machine part (shells, tubes, frames: ~3000), not solid
// metal (steel 7850): a solid capsule standing in for a robot strut would otherwise weigh as much as a car part.
// add_material {density} sets your own (7850 for solid steel, 19300 for solid gold).
export const MATERIAL_PRESETS = {
  flesh: { metal: 0, rough: 0.75, density: 1000, desc: 'default for flesh' },
  hard: { metal: 0.2, rough: 0.45, density: 1500, desc: 'default for solids' },
  skin: { metal: 0, rough: 0.6, density: 1000 }, cloth: { metal: 0, rough: 0.92, density: 1000 }, leather: { metal: 0, rough: 0.65, density: 1000 },
  fur: { metal: 0, rough: 0.97, density: 1000, fur: true, desc: 'baked exports get strands that follow the body + sheen' }, wood: { metal: 0, rough: 0.8, density: 700, grain: 'wood', desc: 'baked exports get grain along the part' }, stone: { metal: 0, rough: 0.95, density: 2500 },
  bone: { metal: 0, rough: 0.7, density: 1900 }, chitin: { metal: 0, rough: 0.35, density: 1200, desc: 'shell / carapace: glossy' },
  plastic: { metal: 0, rough: 0.4, density: 1100 }, gloss: { metal: 0, rough: 0.15, density: 1000 }, matte: { metal: 0, rough: 1, density: 1000 },
  rubber: { metal: 0, rough: 0.95, density: 1100 }, ceramic: { metal: 0, rough: 0.25, density: 2400 }, paint: { metal: 0, rough: 0.5, density: 2700, desc: 'painted metal' },
  metal: { metal: 1, rough: 0.35, density: 2700 }, steel: { metal: 1, rough: 0.3, density: 3000 }, iron: { metal: 1, rough: 0.6, density: 3000 },
  brushed: { metal: 1, rough: 0.5, density: 2700, grain: 'brushed', desc: 'baked exports get fine brushing along the part' }, chrome: { metal: 1, rough: 0.06, density: 3000 }, gold: { metal: 1, rough: 0.25, density: 3000, desc: 'gold / brass finish' },
  rust: { metal: 0.3, rough: 0.9, density: 3000 },
  plumage: { metal: 0, rough: 0.8, density: 1000, feathers: true, desc: 'feathers: overlapping rows along the body in baked exports' },
  scaly: { metal: 0, rough: 0.45, density: 1000, scales: true, desc: 'reptile / fish scales: overlapping rows along the body in baked exports' },
  worn_metal: { metal: 1, rough: 0.5, density: 3000, wear: 0.6, grain: 'brushed', desc: 'used bare metal: bright rubbed edges, grime in the corners, scratches (baked exports)' },
  chipped_paint: { metal: 0, rough: 0.5, density: 2700, wear: 0.6, wearUnder: 'metal', desc: 'painted metal with the paint chipped to bare steel along its edges (baked exports)' },
  glow: { metal: 0, rough: 0.5, emissive: 'self', glow: 1, density: 1000, desc: 'lights, eyes, screens: emits its own colour' },
};
export const MATERIAL_FIELDS = ['material', 'metal', 'rough', 'emissive', 'glow', 'opacity'];
export const hasMaterialFields = (o) => MATERIAL_FIELDS.some((k) => o[k] != null);

// -> {key, name, metal, rough, emissive:[r,g,b] (0..1, already x glow)}. `base` = 'flesh' or 'hard'.
export function resolveMaterial(state, owner, base, parseColor) {
  const name = owner.material || base;
  const def = MATERIAL_PRESETS[name] || state.materials?.[name];
  if (!def) throw new Error(`unknown material '${name}'`);
  const parent = def.base ? MATERIAL_PRESETS[def.base] || state.materials?.[def.base] || {} : {};
  const pick = (k, d) => owner[k] ?? def[k] ?? parent[k] ?? d;
  const metal = clamp01(pick('metal', 0)), rough = clamp01(pick('rough', 0.75));
  const em = pick('emissive', null), glow = Math.max(0, pick('glow', em != null ? 1 : 0));
  const rgb = parseColor(owner.color, base === 'hard' ? '#9aa0a6' : '#d8c0a8');
  const erg = em == null || glow === 0 ? [0, 0, 0] : (em === 'self' || em === true ? rgb : parseColor(em)).map((c) => c * glow);
  const opacity = clamp01(pick('opacity', 1)); // below 1: glass (glTF alphaMode BLEND)
  const key = `${name}|${r3(metal)}|${r3(rough)}|${erg.map(r3).join(',')}${opacity < 1 ? `|a${r3(opacity)}` : ''}`;
  const texture = pick('texture', null);
  const tex = texture ? { name: texture, scale: pick('textureScale', 0.1), mode: pick('textureMode', 'detail'), strength: pick('textureStrength', 1), bump: pick('textureBump', 0) } : null;
  // bump: fine relief for the baked normal map (core/normals.js): a procedural kind + feature size + depth
  const bt = pick('bump', null), bump = bt ? { type: bt, ...(pick('bumpScale', null) != null ? { scale: pick('bumpScale', null) } : {}), ...(pick('bumpDepth', null) != null ? { depth: pick('bumpDepth', null) } : {}) } : null;
  // fur: strands in the baked colour and normal map + sheen (core/fur.js); null fields = that file's defaults
  const fur = pick('fur', false) ? Object.fromEntries([['length', 'furLength'], ['width', 'furWidth'], ['contrast', 'furContrast'], ['depth', 'furDepth'], ['sheen', 'furSheen']].map(([k, f]) => [k, pick(f, null)]).filter(([, v]) => v != null)) : null;
  // grain / wear: wood grain, brushing, worn edges + grime + scratches in baked exports (core/finish.js)
  const gk = pick('grain', null), grain = gk ? { kind: gk, ...(pick('grainScale', null) != null ? { scale: pick('grainScale', null) } : {}), ...(pick('grainContrast', null) != null ? { contrast: pick('grainContrast', null) } : {}) } : null;
  // feathers / scales: overlapping tiles along the body (core/feathers.js)
  const fk = pick('scales', false) ? 'scale' : pick('feathers', false) ? 'feather' : null;
  const feathers = fk ? { kind: fk, ...(pick('featherSize', null) != null ? { size: pick('featherSize', null) } : {}), ...(pick('featherContrast', null) != null ? { contrast: pick('featherContrast', null) } : {}) } : null;
  const wa = pick('wear', 0), wear = wa > 0 ? { amount: wa, ...(pick('wearUnder', null) ? { under: pick('wearUnder', null) } : {}) } : null;
  const ao = pick('ao', null); // (add_material ao: this material's baked AO strength, in place of settings.ao)
  return { key, name, metal, rough, emissive: erg, ...(ao != null ? { ao: clamp01(ao) } : {}), ...(opacity < 1 ? { opacity } : {}), density: materialDensity(state, name), ...(tex ? { tex } : {}), ...(bump ? { bump } : {}), ...(fur ? { fur } : {}), ...(grain ? { grain } : {}), ...(wear ? { wear } : {}), ...(feathers ? { feathers } : {}), ...(pick('skin', null) ? { skin: pick('skin', null) } : {}) };
}
// kg/m^3 of a preset or add_material (its own density, else its base's, down the chain; 1000 if none says)
export function materialDensity(state, name, seen = new Set()) {
  const def = MATERIAL_PRESETS[name] || state.materials?.[name];
  if (!def || seen.has(name)) return 1000;
  seen.add(name);
  return def.density ?? (def.base ? materialDensity(state, def.base, seen) : 1000);
}
const clamp01 = (x) => Math.max(0, Math.min(1, x));
const r3 = (x) => Math.round(x * 1000) / 1000;

// Validate an op's material fields at apply time (so a typo fails the op, not the build).
export function checkMaterialFields(state, p, parseColor) {
  if (p.material != null && !MATERIAL_PRESETS[p.material] && !state.materials?.[p.material]) {
    const names = [...Object.keys(MATERIAL_PRESETS), ...Object.keys(state.materials || {})];
    const lc = String(p.material).toLowerCase(), hint = names.find((n) => n.toLowerCase() === lc) || names.find((n) => n.startsWith(lc.slice(0, 3)));
    throw new Error(`unknown material '${p.material}'${hint ? ` (did you mean '${hint}'?)` : ''}. Presets: ${Object.keys(MATERIAL_PRESETS).join(', ')}; or define one with add_material`);
  }
  for (const k of ['metal', 'rough', 'opacity']) if (p[k] != null && !(p[k] >= 0 && p[k] <= 1)) throw new Error(`${k} must be 0..1 (got ${p[k]})`);
  if (p.glow != null && !(p.glow >= 0)) throw new Error(`glow must be >= 0 (got ${p.glow})`);
  if (p.emissive != null && p.emissive !== 'self' && p.emissive !== true) parseColor(p.emissive);
}
