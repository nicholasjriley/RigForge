// guide {topic:'kit'}: every function the shared kit (kit/*.mjs) exports, one line each, read from the files
// themselves (the signature, and the first sentence of the comment above it), so the catalogue cannot go stale.
// Shared parts went unused because nobody found them (trackUnit and twoLink had 0 uses across 19 faction folders):
// check here before writing a helper.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from '../core/paths.js';
import { moduleDocs } from '../kit/modules.mjs';

const ABOUT = {
  'mech.mjs': 'the generator kit: createDoc (K.bone / hinge / box / cyl / hull / plate..., K.audit, K.write), wheel, ram, clevis, lamp, bolts, maths',
  'bird.mjs': "the bird kit: a species card -> a complete bird (also new_skeleton {template:'bird', species}), marks, wings, gaits and flight clips",
  'building.mjs': 'building parts: plates by basis, windows, awnings, bulbs, doors with a declared lane, turrets with a footprint sweep, key helpers',
  'modules.mjs': 'attachment modules (attach_module op): kiss lips with their door and clips, as a unit with a key-map sidecar',
  'verify.mjs': 'verify scripts: openUnit -> U.contract(), U.audit(), U.skate(), U.span(), U.lowest(), U.footprintEveryFrame(), U.onYaw(), U.done({out})',
  'track.mjs': 'tracked running gear', 'fittings.mjs': 'turret ring, hatch, handrail, exhaust, glass', 'crane.mjs': 'booms, hooks, telescopes',
  'legs.mjs': 'mech legs, canopy, sensor head, container', 'air.mjs': 'tilt nacelles, landing gear', 'detail.mjs': 'surface and shape detail',
};
// first sentence of the comment block that ends right above line i
function docAbove(lines, i) {
  const out = [];
  for (let k = i - 1; k >= 0 && /^\s*\/\//.test(lines[k]) && !/^\s*\/\/\s*-{3,}/.test(lines[k]); k--) out.unshift(lines[k].replace(/^\s*\/\/\s?/, ''));
  const text = out.join(' ').replace(/\s+/g, ' ').trim();
  if (!text) return '';
  const m = /^(.{20,220}?[.:;])(\s|$)/.exec(text);
  return (m ? m[1] : text.slice(0, 200)).replace(/[:;]$/, '');
}
export function kitCatalog({ module: only = null, maxChars = 24000 } = {}) {
  const dir = path.join(ROOT, 'kit');
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.mjs') && f !== 'index.mjs' && (!only || f === only || f === `${only}.mjs`)).sort((a, b) => (a === 'mech.mjs' ? -1 : b === 'mech.mjs' ? 1 : a.localeCompare(b)));
  if (only && !files.length) return `no kit module '${only}'. Modules: ${fs.readdirSync(dir).filter((f) => f.endsWith('.mjs') && f !== 'index.mjs').map((f) => f.replace('.mjs', '')).join(', ')}`;
  const out = [`RIG FORGE KIT (kit/*.mjs): shared parts for generator scripts. CHECK HERE BEFORE WRITING A HELPER. import { ... } from '<rig-forge>/kit/<module>'. ${only ? '' : "guide {topic:'kit', module:'bird'} lists one module in full."}`];
  for (const f of files) {
    const lines = fs.readFileSync(path.join(dir, f), 'utf8').split(/\r?\n/), rows = [];
    lines.forEach((ln, i) => {
      let m = /^export (?:async )?function\s+(\w+)\s*\(([^)]*)\)?/.exec(ln);
      if (m) { rows.push(`  ${m[1]}(${m[2].replace(/\s+/g, ' ').slice(0, 90)}${m[2].length > 90 ? '...' : ''})${docAbove(lines, i) ? `: ${docAbove(lines, i)}` : ''}`); return; }
      m = /^export const\s+(\w+)\s*=\s*(.*)$/.exec(ln);
      if (m) { const fn = /^(?:async\s*)?\(([^)]*)\)\s*=>/.exec(m[2]); const d = docAbove(lines, i); if (fn || d || /^[A-Z_]+$/.test(m[1])) rows.push(`  ${m[1]}${fn ? `(${fn[1].slice(0, 90)})` : ''}${d ? `: ${d}` : ''}`); }
    });
    const reexp = lines.filter((l) => /^export \{[^}]+\}/.test(l)).flatMap((l) => /\{([^}]+)\}/.exec(l)[1].split(',').map((x) => x.trim().split(/\s+as\s+/).pop())).filter(Boolean);
    if (!rows.length && !reexp.length) continue;
    out.push('', `${f}${ABOUT[f] ? ` - ${ABOUT[f]}` : ''}`, ...(only ? rows : rows.slice(0, 40)), ...(!only && rows.length > 40 ? [`  and (one line each with guide {topic:'kit', module:'${f.replace('.mjs', '')}'}): ${rows.slice(40).map((r) => r.trim().split(/[(:]/)[0]).join(', ')}`] : []), ...(reexp.length ? [`  also exports: ${reexp.join(', ')}`] : []));
  }
  if (only && /^modules(\.mjs)?$/.test(only)) out.push('', 'attach_module kinds and their params (* = required):', moduleDocs());
  const text = out.join('\n');
  return text.length > maxChars ? text.slice(0, maxChars) + `\n... (cut at ${maxChars} characters: ask for one module)` : text;
}
