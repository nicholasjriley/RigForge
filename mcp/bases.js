// Bases: ready-made starting models for new_model {type}, kept as op lists in JSON files. Rig Forge ships some in
// rig-forge/bases/ (goblin...); a model (or a person) adds more with save_base, into <models>/bases/, so the next
// new_model {type:'that word'} starts from it instead of a generic template. That is the way out when no built-in
// type fits a brief: build it once (new_model with the closest type, reshape it), save_base it, reuse it.
//   { type, aliases: [], description, ops: [...], next?, height?, saved, from? }
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MODELS } from '../core/paths.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const SHIPPED_DIR = path.join(ROOT, 'bases');
export const userDir = () => path.join(MODELS, 'bases');
// built-in new_model types a saved base may not take over (their scaffolds are code)
export const RESERVED = ['vehicle', 'buggy', 'walker', 'prop', 'crystal', 'humanoid', 'quadruped', 'bird', 'fish', 'serpent', 'spider', 'crab', 'insect', 'scorpion', 'centipede', 'octopus', 'squid', 'arthropod', 'tentacled'];

const word = (s) => String(s || '').toLowerCase().trim().replace(/[\s-]+/g, '_');
function readDir(dir, where) {
  let files = [];
  try { files = fs.readdirSync(dir).filter((f) => f.endsWith('.json')); } catch { return []; }
  return files.map((f) => { try { const b = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); return Array.isArray(b.ops) && b.type ? { ...b, where, file: path.join(dir, f) } : null; } catch { return null; } }).filter(Boolean);
}
// every base, the user's own first (a saved 'goblin' wins over a shipped one); RF_BASES=off hides the user's saved
// bases (a from-scratch test run), shipped ones stay
export function listBases() {
  const off = process.env.RF_BASES === 'off';
  const seen = new Set(), out = [];
  for (const b of [...(off ? [] : readDir(userDir(), 'yours')), ...readDir(SHIPPED_DIR, 'shipped')]) if (!seen.has(b.type)) { seen.add(b.type); out.push(b); }
  return out;
}
// the base a word names: its type or an alias, singular or plural ("goblins", "Goblin")
export function findBase(w) {
  const t = word(w), s = t.replace(/s$/, '');
  return listBases().find((b) => [b.type, ...(b.aliases || [])].map(word).some((x) => x === t || x === s)) || null;
}

// A free base name: `want` when no base (yours, even hidden by RF_BASES=off, or shipped), alias, reserved word or
// `taken(name)` holds it, else want_2, want_3... save_base used to refuse (115 refusals in 186 lite calls); a small
// model then spent turns guessing names. It now saves under a free name and says which.
export const baseWord = (w) => word(w).replace(/[^a-z0-9_]/g, '').replace(/^[^a-z]+/, '').slice(0, 31) || 'base';
export function freeBaseName(want, taken = () => false) {
  const t = baseWord(want);
  const held = new Set([...readDir(userDir(), 'yours'), ...readDir(SHIPPED_DIR, 'shipped')].flatMap((b) => [b.type, ...(b.aliases || [])].map(word)));
  const busy = (n) => held.has(n) || RESERVED.includes(n) || taken(n);
  if (!busy(t)) return t;
  for (let i = 2; i < 1000; i++) { const n = `${t.slice(0, 26)}_${i}`; if (!busy(n)) return n; }
  throw new Error(`save_base: no free name like '${t}'`);
}
export const yourBase = (w) => readDir(userDir(), 'yours').find((b) => b.type === word(w)) || null;

// save a doc's ops as a base; returns the saved record (without its ops)
export function saveBase({ type, aliases = [], description, ops, next = null, from = null, replace = false, height = null }) {
  const t = word(type);
  if (!/^[a-z][a-z0-9_]{1,30}$/.test(t)) throw new Error(`save_base.type: one word for the kind of thing (letters, digits, _), e.g. 'goblin', 'jellyfish_lamp'; got ${JSON.stringify(type)}`);
  if (RESERVED.includes(t)) throw new Error(`save_base.type: '${t}' is a built-in new_model type; pick a more specific word (e.g. '${t}_scout')`);
  if (!description || String(description).trim().length < 8) throw new Error('save_base.description: say in a sentence what this base is (a model reads it to choose a base)');
  if (!Array.isArray(ops) || !ops.length) throw new Error(`save_base: the doc has no ops yet: build it first`);
  const dir = userDir(), file = path.join(dir, `${t}.json`);
  const mine = readDir(dir, 'yours').find((b) => b.type === t);
  if (mine && !replace) throw new Error(`save_base: you already saved a base '${t}' (${mine.description}). replace:true overwrites it, or pick another type`);
  // a run told to ignore saved bases (a blank start) may not overwrite one it was never shown
  if (mine && process.env.RF_BASES === 'off') throw new Error(`save_base: a base '${t}' already exists, and this run started without saved bases, so it may not replace it: save under another type (e.g. '${t}_2')`);
  fs.mkdirSync(dir, { recursive: true });
  // replacing keeps the old one (a small model once replaced a good base with a grey box)
  if (mine) { const keep = path.join(dir, '.replaced'); fs.mkdirSync(keep, { recursive: true }); fs.copyFileSync(mine.file, path.join(keep, `${t}-${new Date().toISOString().replace(/[:.]/g, '-')}.json`)); }
  // an alias that is already another base's type would hide that base: leave it out and say so
  const others = new Set(listBases().filter((b) => b.type !== t).map((b) => b.type));
  const asked = [...new Set([aliases].flat().map(word).filter((a) => a && a !== t && !RESERVED.includes(a)))];
  const dropped = asked.filter((a) => others.has(a));
  const rec = { type: t, aliases: asked.filter((a) => !others.has(a)), description: String(description).trim(), ...(next ? { next: String(next) } : {}),
    ...(height ? { height } : {}), saved: new Date().toISOString(), ...(from ? { from } : {}), ops };
  fs.writeFileSync(file, JSON.stringify(rec, null, 1));
  const { ops: _o, ...head } = rec;
  return { ...head, where: 'yours', file, ...(dropped.length ? { dropped } : {}) };
}

// a short catalogue line per base, for guide and error messages
export const baseLine = (b) => `${b.type}${b.aliases?.length ? ` (also ${b.aliases.join(', ')})` : ''}: ${b.description}`;
