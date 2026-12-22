// Model prices for the agent's cost analysis: USD per 1M tokens (input, output incl. thinking), paid Standard tier.
// Read from Google's pricing page (aistudio.google.com/docs/pricing) on 2026-11-25. Prices change: dated steps are
// written as a schedule, and anything here can be overridden from the viewer (saved to data/agent-prices.json).
// Models on a FREE tier cost nothing on that tier; the analysis shows what the same tokens would cost at paid rates.
import fs from 'node:fs';
import path from 'node:path';
import { HOME } from '../core/paths.js';

// the work folder (the checkout itself in a git checkout; ~/RigForge when installed: the install folder is read-only)
export const PRICES_FILE = path.join(HOME, 'data', 'agent-prices.json');
export const PRICES_AS_OF = '2026-11-25';
export const PRICES_SOURCE = 'https://aistudio.google.com/docs/pricing';

// schedule: [{until:'YYYY-MM-DD', in, out}, ..., {in, out}] (the first entry whose date has not passed applies)
// over200k: {in, out} for prompts above 200k tokens; free: the model has a free tier
export const DEFAULT_PRICES = {
  // cache: the price of input tokens Gemini serves from its context cache (each step resends the conversation, so
  // most input after the first steps is cached)
  'gemini-3.5-flash-lite': { in: 0.30, out: 2.50, cache: 0.03, free: true },
  'gemini-3.8-flash': { schedule: [{ until: '2026-12-31', in: 0.75, out: 3.75, cache: 0.075 }, { in: 1.50, out: 7.50, cache: 0.15 }], free: true },
  'gemini-3.6-flash': { schedule: [{ until: '2026-12-31', in: 0.75, out: 3.75, cache: 0.075 }, { in: 1.50, out: 7.50, cache: 0.15 }], free: true },
  'gemini-4-hydrogen': { in: 1.50, out: 7.50, cache: 0.075, free: true },
  'gemini-4-argon': { schedule: [{ until: '2026-11-30', in: 2.00, out: 10.00, cache: 0.10 }, { in: 4.00, out: 20.00, cache: 0.20 }], free: false },
  'gemini-4-carbon': { schedule: [{ until: '2026-11-30', in: 2.00, out: 10.00, cache: 0.10 }, { in: 4.00, out: 20.00, cache: 0.20 }], free: false },
  'gemini-4-neon': { in: 3.00, out: 15.00, cache: 0.15, free: false },
  // moving aliases: priced as the model they are ASSUMED to point at on 2026-11-25 (the ledger records the model the
  // API reports serving, to check)
  'gemini-flash-lite-latest': { in: 0.30, out: 2.50, cache: 0.03, free: true, alias: 'gemini-3.5-flash-lite' },
  'gemini-flash-latest': { schedule: [{ until: '2026-12-31', in: 0.75, out: 3.75, cache: 0.075 }, { in: 1.50, out: 7.50, cache: 0.15 }], free: true, alias: 'gemini-3.8-flash' },
  // older models (from the page's summary half: verify before relying on them)
  'gemini-3.1-flash-lite': { in: 0.25, out: 1.50, free: true },
  'gemini-3-flash-preview': { in: 0.50, out: 3.00, free: true },
  'gemini-3.1-pro-preview': { in: 2.00, out: 12.00, over200k: { in: 4.00, out: 18.00 }, free: false },
  'gemini-2.5-pro': { in: 1.25, out: 10.00, over200k: { in: 2.50, out: 15.00 }, free: true },
  'gemini-2.5-flash': { in: 0.30, out: 2.50, free: true },
  'gemini-2.5-flash-lite': { in: 0.10, out: 0.40, free: true },
};

export function loadPrices() {
  let over = {};
  try { over = JSON.parse(fs.readFileSync(PRICES_FILE, 'utf8')); } catch {}
  return { ...DEFAULT_PRICES, ...over };
}
export function savePrices(table) {
  // only what differs from the defaults is saved, so later default updates still reach untouched models
  const diff = {};
  for (const [k, v] of Object.entries(table || {})) if (JSON.stringify(v) !== JSON.stringify(DEFAULT_PRICES[k])) diff[k] = v;
  fs.mkdirSync(path.dirname(PRICES_FILE), { recursive: true });
  fs.writeFileSync(PRICES_FILE, JSON.stringify(diff, null, 1));
  return loadPrices();
}

// the price entry for a model id: exact, else the longest known name it starts with ("gemini-3.5-flash-lite-001")
export function priceEntry(model, table = loadPrices()) {
  const id = String(model || '').replace(/^models\//, '');
  if (table[id]) return { id, ...table[id] };
  const k = Object.keys(table).filter((n) => id.startsWith(n)).sort((a, b) => b.length - a.length)[0];
  return k ? { id: k, ...table[k] } : null;
}
// {in, out} per 1M tokens on a date, for a prompt of this size; null when the model has no price (local, unknown)
export function rateOf(model, { date = new Date(), prompt = 0, table } = {}) {
  const e = priceEntry(model, table);
  if (!e) return null;
  const day = (date instanceof Date ? date : new Date(date)).toISOString().slice(0, 10);
  let r = e.schedule ? (e.schedule.find((s) => !s.until || day <= s.until) || e.schedule.at(-1)) : { in: e.in, out: e.out, cache: e.cache };
  if (e.over200k && prompt > 200000) r = e.over200k;
  const rin = Number(r.in) || 0;
  // no listed cache price: a quarter of the input price (Gemini 2.5's ratio), marked as a guess
  return { in: rin, out: Number(r.out) || 0, cache: r.cache != null ? Number(r.cache) : rin * 0.25, cacheGuess: r.cache == null, free: !!e.free, priced: e.id };
}
// cost of a request: cached input at the cache price, the rest of the input and all output at their prices
export function costOf(model, tin, tout, opts = {}) {
  const r = rateOf(model, { ...opts, prompt: opts.prompt ?? tin });
  if (!r) return null;
  const cached = Math.min(tin, Math.max(0, opts.cached || 0));
  return ((tin - cached) * r.in + cached * r.cache + tout * r.out) / 1e6;
}
