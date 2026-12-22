// An agent loop: a chat model drives rig-forge over MCP (it starts mcp/server.js and calls its tools). Used by the
// viewer's Agent panel (server.js /api/agent/*) and by tools/local-agent.mjs.
//
// Providers speak the OpenAI chat-completions dialect with tool calls:
//   lmstudio  - LM Studio's local server (no key), or any OpenAI-compatible local endpoint (base)
//   gemini    - Google's Gemini API through its OpenAI-compatible endpoint (an API key from aistudio.google.com)
// Gemini models can SEE: with vision on, a render result goes back to the model as an image, so it can judge its own
// model by looking (local text-only models get the text views from look instead).
// Every request's tokens (in, out incl. thinking) go to data/agent-usage.jsonl with its cost at that day's price
// (mcp/prices.js); usageSummary() totals them per model. The API key is only sent to the provider: never logged or saved.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { rateOf, costOf, loadPrices } from './prices.js';
import { quickstartText, builtinWord } from './lite.js';
import { listBases } from './bases.js';
import { HOME, MODELS } from '../core/paths.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// ledger, logs, exports and models live in the work folder (= ROOT in a git checkout, ~/RigForge when installed)
export const USAGE_FILE = path.join(HOME, 'data', 'agent-usage.jsonl');

export const PROVIDERS = {
  lmstudio: { label: 'LM Studio (local)', base: 'http://localhost:1234/v1', key: false, vision: false, profile: 'lite', ctx: 24000, local: true },
  gemini: { label: 'Google Gemini', base: 'https://generativelanguage.googleapis.com/v1beta/openai', key: true, vision: true, profile: 'lite', ctx: 60000,
    // shown until a key loads the live list
    models: ['gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gemini-4-hydrogen', 'gemini-4-argon', 'gemini-4-carbon'] },
};

const authHeaders = (p, key) => ({ 'content-type': 'application/json', ...(p.key && key ? { authorization: `Bearer ${key}` } : {}) });
const providerOf = (name, base) => { const p = PROVIDERS[name]; if (!p) throw new Error(`provider '${name}': one of ${Object.keys(PROVIDERS).join(', ')}`); return { ...p, name, base: (base || p.base).replace(/\/+$/, '') }; };

// the chat models a provider offers (Gemini: generation models only)
export async function listModels(name, { key, base } = {}) {
  const p = providerOf(name, base);
  if (p.key && !key) return { models: p.models || [], note: 'enter an API key to load the full list' };
  const r = await fetch(`${p.base}/models`, { headers: authHeaders(p, key), signal: AbortSignal.timeout(15000) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(errText(p.label, r.status, j));
  let ids = (j.data || []).map((m) => String(m.id).replace(/^models\//, ''));
  if (name === 'gemini') ids = ids.filter((id) => /^gemini/.test(id) && !/embedding|imagen|image|banana|tts|audio|live|transcribe|robotics|omni|aqa|decision|computer-use|genie/.test(id)).sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
  return { models: ids };
}

function errText(who, status, j) {
  const m = j?.error?.message || j?.[0]?.error?.message || JSON.stringify(j).slice(0, 300);
  if ((status === 400 && /api.?key/i.test(m)) || status === 401 || status === 403) return `${who}: the API key was refused (${status}): ${m}`;
  if (status === 404) return `${who}: not found (${status}): ${m}. Pick another model.`;
  if (status === 429) return `${who}: rate limited (429): ${m}`;
  return `${who}: HTTP ${status}: ${m}`;
}

// Gemini takes a subset of JSON Schema for function parameters: keep type/description/properties/required/items/enum
function cleanSchema(s) {
  if (!s || typeof s !== 'object') return s;
  if (Array.isArray(s)) return s.map(cleanSchema);
  let t = s.type;
  if (Array.isArray(t)) t = t.find((x) => x !== 'null') || 'string';
  if (!t && (s.anyOf || s.oneOf)) { const alt = (s.anyOf || s.oneOf).find((x) => x && x.type && x.type !== 'null'); if (alt) return cleanSchema({ ...alt, description: s.description ?? alt.description }); t = 'string'; }
  const out = {};
  if (t) out.type = t;
  if (s.description) out.description = String(s.description).slice(0, 1000);
  if (Array.isArray(s.enum)) out.enum = s.enum.map(String);
  if (t === 'object') {
    out.properties = {};
    for (const [k, v] of Object.entries(s.properties || {})) out.properties[k] = cleanSchema(v);
    const req = (s.required || []).filter((k) => out.properties[k]);
    if (req.length) out.required = req;
  }
  if (t === 'array') { out.items = cleanSchema(s.items && !Array.isArray(s.items) ? s.items : { type: 'string' }); if (!out.items?.type) out.items = { type: 'string' }; }
  return out;
}

// tokens of one reply: in = prompt, out = completion + thinking (both bill as output)
function tokensOf(usage) {
  if (!usage) return { in: 0, out: 0, thinking: 0, cached: 0 };
  const tin = usage.prompt_tokens || 0, comp = usage.completion_tokens || 0;
  const thinking = usage.completion_tokens_details?.reasoning_tokens || Math.max(0, (usage.total_tokens || 0) - tin - comp);
  return { in: tin, out: comp + thinking, thinking, cached: usage.prompt_tokens_details?.cached_tokens || 0 };
}

function ledger(row) { try { fs.mkdirSync(path.dirname(USAGE_FILE), { recursive: true }); fs.appendFileSync(USAGE_FILE, JSON.stringify(row) + '\n'); } catch {} }

// one chat request, with retries on rate limits and transient errors
async function chat(p, key, body, signal, onEvent) {
  for (let attempt = 0; ; attempt++) {
    let r;
    try { r = await fetch(`${p.base}/chat/completions`, { method: 'POST', headers: authHeaders(p, key), body: JSON.stringify(body), signal: AbortSignal.any([AbortSignal.timeout(600000), ...(signal ? [signal] : [])]) }); }
    catch (e) {
      // a dropped connection ("fetch failed"): wait and try again, unless the run was stopped
      if (signal?.aborted || attempt >= 4) throw e;
      const wait = 3 * 2 ** attempt;
      onEvent?.({ type: 'note', text: `network error (${e.cause?.code || e.message}): retrying in ${wait} s` });
      await new Promise((ok) => setTimeout(ok, wait * 1000));
      continue;
    }
    const j = await r.json().catch(() => ({}));
    if (r.ok) return j;
    if ((r.status === 429 || r.status >= 500) && attempt < 4) {
      const wait = Math.min(60, Number(r.headers.get('retry-after')) || 4 * 2 ** attempt);
      onEvent?.({ type: 'note', text: `${r.status === 429 ? 'rate limited' : `server error ${r.status}`}: waiting ${wait} s` });
      await new Promise((ok) => setTimeout(ok, wait * 1000));
      continue;
    }
    throw new Error(errText(`${p.label} ${body.model}`, r.status, j));
  }
}

// run the agent; onEvent gets {type:'start'|'call'|'say'|'usage'|'note'|'done'|'error', ...}; returns the verdict
export async function runAgent(o) {
  const p = providerOf(o.provider || 'lmstudio', o.base);
  if (p.key && !o.key) throw new Error(`${p.label} needs an API key`);
  if (!o.model) throw new Error('pick a model');
  const DOC = o.doc || 'agent_model', PROFILE = o.profile || p.profile, STEPS = o.steps ?? 40, CTX = o.ctx ?? p.ctx, TEMP = o.temp ?? 0.3;
  const vision = o.vision ?? p.vision, onEvent = o.onEvent || (() => {}), signal = o.signal;
  const RUN = o.run || `${new Date().toISOString().replace(/[:.]/g, '-')}-${DOC}`;
  const LOG = o.log ?? path.join(HOME, 'out', 'agent-logs', `${DOC}.md`);
  fs.mkdirSync(path.dirname(LOG), { recursive: true });
  if (o.fresh) fs.rmSync(path.join(MODELS, `${DOC}.rig.json`), { force: true });

  // ---- MCP client (stdio)
  const srv = spawn(process.execPath, [path.join(ROOT, 'mcp/server.js')], { stdio: ['pipe', 'pipe', 'ignore'], env: { ...process.env, RF_PROFILE: PROFILE, ...(o.replyLevel && o.replyLevel !== 'auto' ? { RF_REPLY_LEVEL: o.replyLevel } : {}), ...(o.savedBases === false ? { RF_BASES: 'off' } : {}) } });
  let buf = '', next = 1;
  const waiting = new Map();
  srv.stdout.on('data', (d) => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i); buf = buf.slice(i + 1); try { const m = JSON.parse(line); waiting.get(m.id)?.(m); waiting.delete(m.id); } catch {} } });
  const rpc = (method, params) => new Promise((ok) => { const id = next++; waiting.set(id, ok); srv.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n'); });
  const callTool = async (name, args) => {
    const r = await rpc('tools/call', { name, arguments: args });
    if (r.error) return { err: true, text: `ERROR: ${r.error.message}`, images: [] };
    const c = r.result?.content || [], images = c.filter((x) => x.type === 'image');
    const t = c.map((x) => (x.type === 'text' ? x.text : x.type === 'image' ? (vision ? '[image: shown to you below]' : '[image omitted: this agent sees text only; use look for text views]') : '')).join('\n');
    return { err: !!r.result?.isError, text: (r.result?.isError ? 'ERROR: ' : '') + t, images };
  };
  const t0 = Date.now(), prices = loadPrices();
  const stats = { requests: 0, calls: 0, errors: 0, byTool: {}, ms: 0, in: 0, out: 0, thinking: 0, cached: 0, cost: 0, priced: true };
  const log = [`# agent: ${p.label} ${o.model} (${PROFILE})`, `task: ${o.task}`, `doc: ${DOC}`, ''];
  let finalText = '', failure = null, reviewed = false;
  try {
    const init = await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'rig-forge-agent', version: '0' } });
    const tools = (await rpc('tools/list', {})).result.tools.filter((t) => t.name !== 'info' && (vision || t.name !== 'render'));
    const fnTools = tools.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: p.name === 'gemini' ? cleanSchema(t.inputSchema) : t.inputSchema } }));
    // saved bases the task names ("goblin" in "a goblin-like little person"): say so up front, or a small model settles for humanoid
    // (single words, and runs of two or three joined by _ so "pirate ship" finds pirate_ship, "hot air balloon" hot_air_balloon)
    const tw0 = String(o.task).toLowerCase().split(/[^a-z0-9_]+/).filter(Boolean);
    const grams = tw0.flatMap((w, i) => [w, tw0[i + 1] ? `${w}_${tw0[i + 1]}` : null, tw0[i + 2] ? `${w}_${tw0[i + 1]}_${tw0[i + 2]}` : null]).filter(Boolean);
    const taskWords = new Set(grams.flatMap((w) => [w, w.replace(/s$/, ''), w.replace(/(like|ish)$/, '')]));
    // (savedBases false: only the shipped bases count; the flag is set just for this lookup, the server serves others)
    const prevBases = process.env.RF_BASES;
    if (o.savedBases === false) process.env.RF_BASES = 'off';
    let hits, qsText, builtinFirst = null;
    try {
      qsText = PROFILE === 'lite' ? quickstartText() : '';
      // ranked by where the task first names one (the subject usually comes first: "a robot that rings a bell"), at most 3
      const order = String(o.task).toLowerCase().split(/[^a-z0-9_]+/).filter(Boolean);
      const at = (b) => { let best = Infinity; [b.type, ...(b.aliases || [])].forEach((w) => order.forEach((x, i) => { for (const g of [x, `${x}_${order[i + 1]}`, `${x}_${order[i + 1]}_${order[i + 2]}`]) if (g === w || g.replace(/s$/, '') === w || g.replace(/(like|ish)$/, '') === w) best = Math.min(best, i); })); return best; };
      // a longer name wins over its own first word at the same spot ("pirate ship" is the ship, not the pirate)
      const span = (b) => Math.max(...[b.type, ...(b.aliases || [])].filter((w) => taskWords.has(w)).map((w) => w.split('_').length));
      hits = PROFILE === 'lite' ? listBases().filter((b) => [b.type, ...(b.aliases || [])].some((w) => taskWords.has(w))).sort((x, y) => at(x) - at(y) || span(y) - span(x)).slice(0, 3) : [];
      // a built-in type named before every base word ("a dog chewing bones"): the subject is that type, not the base
      const bi = order.findIndex((w) => builtinWord(w));
      builtinFirst = hits.length && bi >= 0 && bi < at(hits[0]) ? order[bi] : null;
    }
    finally { if (prevBases === undefined) delete process.env.RF_BASES; else process.env.RF_BASES = prevBases; }
    const SYSTEM = `You are a 3D modelling agent. You build models with the rig-forge tools, one small step per tool call.
Start by calling guide. The model name (doc) is '${DOC}': always use exactly this doc name. After every call read the
reply and follow its "next" hint. ERRORS must be fixed. WARNINGS are advice: fix them when the fix is quick, otherwise
keep building. Never undo a step just because the score dropped: render or look first, and undo only if the step itself
is wrong (undo takes back your last whole call, and a render after it shows the model WITHOUT that step). Use add_part for wheels, turrets,
hatches, lamps and other machine parts. Give every part a color and a material that suit it (wood, stone, metal, cloth;
no colour = plain grey). Start from new_model with the type (or saved base) that fits; if none fits, start from
the closest, reshape it, and once the BODY is right (before task-specific gestures) call save_base so that kind of thing
has a base next time. Never save_base a model that started from a base or type of the same kind (it is that base already). For animation and effects use gesture kinds (guide {ops:['gesture']}): they add
the motion AND the effect parts (prints, drops, smoke) themselves; add every gesture the task asks for.
${vision ? 'Call render {doc, clip, t} to SEE the model (you get the picture back); look gives text views.' : 'Use look to see the model as text.'}
${hits.length && builtinFirst ? `THE TASK'S SUBJECT looks like '${builtinFirst}' (a built-in type: new_model {doc:'${DOC}', type:'${builtinFirst}'}). It also names ${hits.map((b) => `'${b.type}'`).join(', ')}, ready bases: use one only if the task means that thing.` : hits.length ? `THIS TASK HAS A READY BASE: ${hits.map((b) => `new_model {doc:'${DOC}', type:'${b.type}'} gives ${b.description}`).join('; ')}. Start from the one that IS the thing asked for (not from humanoid)${hits.length > 1 ? '; the others are named in the task as other things' : ''}, and ignore one whose word the task uses another way ("works well", "rock back and forth").
` : ''}When the model is complete, animated, matches the task and check scores 80 or more, call export_glb, then reply with a
one-paragraph summary of what you actually built (only what the tool replies confirm) and no tool call.
${init.result?.instructions || ''}${PROFILE === 'lite' ? `

THE RIG FORGE QUICKSTART (you already have it; call guide only for details):
${qsText}` : ''}`;
    log.push('## system', SYSTEM, '');
    const messages = [{ role: 'system', content: SYSTEM }, { role: 'user', content: `Build this: ${o.task}` }];
    // Keep the conversation small, in a way the provider's cache can use: nothing changes until it passes CTX characters,
    // then the oldest material shrinks in ONE go to half of that (browsing replies to their first line, long op lists in
    // old calls to a stub, old renders dropped; the last 6 messages stay whole). Between those moments every request
    // starts with the same messages, so the cache serves them (rewriting old messages on every request defeated it).
    const BROWSE = new Set(['guide', 'example', 'get_doc', 'look', 'list_docs', 'check']);
    const sizeOf = (m) => (typeof m.content === 'string' ? m.content.length : 4000) + (m.tool_calls ? JSON.stringify(m.tool_calls).length : 0);
    const shortArgs = (str) => {
      try {
        const a = JSON.parse(str || '{}');
        if (Array.isArray(a.ops) && a.ops.length > 2) a.ops = [...a.ops.slice(0, 2), { _shortened: `${a.ops.length - 2} more ops` }];
        for (const [k, v] of Object.entries(a)) if (typeof v === 'string' && v.length > 300) a[k] = v.slice(0, 300) + '...';
        return JSON.stringify(a);
      } catch { return '{}'; }
    };
    // after a trim the next waits until the history has grown by another half budget (few cache breaks per run)
    let compactions = 0, nextAt = CTX;
    const compact = () => {
      let total = messages.reduce((t, m) => t + sizeOf(m), 0);
      if (total <= nextAt) return;
      const before = total, keep = messages.length - 6;
      for (let i = 2; i < keep; i++) {
        const m = messages[i], was = sizeOf(m);
        if (Array.isArray(m.content)) m.content = '(an earlier render, no longer shown)';
        else if (m.role === 'tool' && !m._short) {
          const first = String(m.content).split('\n')[0];
          m.content = BROWSE.has(m._tool) ? `${first.slice(0, 160)} [${m._tool} reply shortened: call it again if you need it]` : m.content.length > 300 ? m.content.slice(0, 300) + ' ...[shortened]' : m.content;
          m._short = true;
        } else if (m.role === 'assistant') {
          if (typeof m.content === 'string' && m.content.length > 400) m.content = m.content.slice(0, 400) + '...';
          if (m.tool_calls) m.tool_calls = m.tool_calls.map((c) => (c.function?.arguments?.length > 300 ? { ...c, function: { ...c.function, arguments: shortArgs(c.function.arguments) } } : c));
        }
        total -= was - sizeOf(m);
      }
      compactions++; nextAt = Math.max(CTX, total + CTX * 0.5);
      onEvent({ type: 'note', text: `shortened older replies (${Math.round(before / 1000)}k -> ${Math.round(total / 1000)}k characters) to keep requests small` });
    };
    // what goes on the wire: only the fields the API knows
    const wire = () => messages.map((m) => ({ role: m.role, content: m.content, ...(m.tool_calls ? { tool_calls: m.tool_calls } : {}), ...(m.tool_call_id ? { tool_call_id: m.tool_call_id } : {}) }));
    onEvent({ type: 'start', run: RUN, provider: p.name, model: o.model, doc: DOC, profile: PROFILE, vision, rate: rateOf(o.model, { table: prices }) });
    for (let step = 0; step < STEPS; step++) {
      if (signal?.aborted) { failure = 'stopped'; break; }
      const ts = Date.now();
      onEvent({ type: 'thinking', step });
      let res;
      compact();
      try { res = await chat(p, o.key, { model: o.model, messages: wire(), tools: fnTools, temperature: TEMP, ...(p.name === 'gemini' ? {} : { max_tokens: 4096 }) }, signal, onEvent); }
      catch (e) { failure = signal?.aborted ? 'stopped' : e.message; log.push(`## step ${step}: request failed`, failure); onEvent({ type: 'note', text: failure }); break; }
      stats.ms += Date.now() - ts; stats.requests++;
      // tokens and cost of this request (local models: tokens only)
      const tk = tokensOf(res.usage), c = p.local ? 0 : costOf(o.model, tk.in, tk.out, { table: prices, cached: tk.cached });
      stats.in += tk.in; stats.out += tk.out; stats.thinking += tk.thinking; stats.cached += tk.cached;
      if (c == null) stats.priced = false; else stats.cost += c;
      ledger({ t: new Date().toISOString(), run: RUN, provider: p.name, model: o.model, ...(res.model && res.model !== o.model ? { served: res.model } : {}), doc: DOC, in: tk.in, out: tk.out, thinking: tk.thinking, cached: tk.cached, cost: c, ms: Date.now() - ts });
      onEvent({ type: 'usage', step, in: tk.in, out: tk.out, thinking: tk.thinking, cost: c, total: { requests: stats.requests, in: stats.in, out: stats.out, cost: stats.priced ? stats.cost : null } });
      const msg = res.choices?.[0]?.message || {}, calls = msg.tool_calls || [];
      messages.push({ role: 'assistant', content: msg.content || '', ...(calls.length ? { tool_calls: calls } : {}) });
      log.push(`## step ${step} (${((Date.now() - ts) / 1000).toFixed(1)} s, ${tk.in} in / ${tk.out} out tokens)`, msg.content ? `assistant: ${msg.content}` : '');
      if (msg.content) onEvent({ type: 'say', step, text: msg.content });
      if (!calls.length) {
        // once, before accepting "done": hold the model to the task, item by item (small models claim what they did not build)
        if (!reviewed && step < STEPS - 2) {
          reviewed = true;
          messages.push({ role: 'user', content: `Before you finish, check the model against the task: "${o.task}". List each thing the task asks for and what in the model provides it (get_doc {doc:'${DOC}'} lists bones, solids and clips; ${vision ? 'render to see it' : 'look to see it'}). If anything is missing or only claimed, add it now with tool calls.${PROFILE === 'lite' ? ` If no new_model type or saved base was really this kind of thing and you built its body yourself, save_base it now (type = the thing, e.g. 'mushroom_creature') so it has a base next time.` : ''} When everything is really there, reply with the final summary and no tool call.` });
          onEvent({ type: 'note', text: 'asked the model to check its work against the task' });
          continue;
        }
        finalText = msg.content || ''; break;
      }
      const pics = [];
      for (const call of calls) {
        let args = {};
        try { args = typeof call.function.arguments === 'string' ? JSON.parse(call.function.arguments || '{}') : call.function.arguments || {}; } catch { args = { _unparsed: call.function.arguments }; }
        const r = args._unparsed ? { err: true, text: `ERROR: the arguments are not valid JSON: ${String(args._unparsed).slice(0, 200)}`, images: [] } : await callTool(call.function.name, args);
        stats.calls++; stats.byTool[call.function.name] = (stats.byTool[call.function.name] || 0) + 1; if (r.err) stats.errors++;
        messages.push({ role: 'tool', tool_call_id: call.id, content: r.text.slice(0, 6000), _tool: call.function.name });
        if (vision) for (const im of r.images.slice(0, 1)) pics.push(im);
        log.push(`### ${call.function.name} ${JSON.stringify(args)}`, '```', r.text.slice(0, 4000), '```');
        // (the picture a render returned rides along so a watcher sees what the model saw; big ones are left out)
        const im = r.images[0], picture = im && im.data.length < 2e6 ? `data:${im.mimeType || 'image/png'};base64,${im.data}` : null;
        onEvent({ type: 'call', step, tool: call.function.name, args, err: r.err, text: r.text.slice(0, 1500), image: !!r.images.length, ...(picture ? { picture } : {}) });
        if (signal?.aborted) break;
      }
      // a picture goes back as a user turn after the tool results (tool messages carry text only)
      for (const im of pics) messages.push({ role: 'user', content: [{ type: 'text', text: 'The render you asked for:' }, { type: 'image_url', image_url: { url: `data:${im.mimeType || 'image/png'};base64,${im.data}` } }] });
      if (step === STEPS - 1) failure = `step limit (${STEPS})`;
    }
    // the verdict, from outside the model
    const check = await callTool('check', { doc: DOC });
    const glb = path.join(HOME, 'out', `${DOC}.glb`), exported = fs.existsSync(glb) && fs.statSync(glb).mtimeMs > t0;
    const verdict = { run: RUN, provider: p.name, model: o.model, doc: DOC, requests: stats.requests, calls: stats.calls, errors: stats.errors, byTool: stats.byTool,
      tokens: { in: stats.in, out: stats.out, thinking: stats.thinking, cached: stats.cached }, cost: p.local ? 0 : stats.priced ? stats.cost : null, free: !!rateOf(o.model, { table: prices })?.free,
      compactions, modelSeconds: Math.round(stats.ms / 1000), wallSeconds: Math.round((Date.now() - t0) / 1000), exported, check: check.text.split('\n').slice(0, 6).join('\n'), final: finalText, ...(failure ? { failure } : {}), log: LOG };
    log.push('## verdict', JSON.stringify({ ...verdict, check: undefined }), '```', check.text, '```', finalText ? `final: ${finalText}` : `final: (none: ${failure || 'step limit'})`);
    onEvent({ type: 'done', ...verdict });
    return verdict;
  } catch (e) {
    onEvent({ type: 'error', text: e.message });
    throw e;
  } finally {
    try { fs.writeFileSync(LOG, log.join('\n')); } catch {}
    srv.kill();
  }
}

// ---- cost analysis over the ledger
export function readUsage() {
  try { return fs.readFileSync(USAGE_FILE, 'utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean); } catch { return []; }
}
// totals per model and per run; what-if: the same tokens at every priced model's rate today
export function usageSummary({ since = null } = {}) {
  const rows = readUsage().filter((r) => !since || r.t >= since), prices = loadPrices();
  const byModel = {}, byRun = {};
  for (const r of rows) {
    const m = (byModel[r.model] ||= { model: r.model, provider: r.provider, runs: new Set(), requests: 0, in: 0, out: 0, thinking: 0, cost: 0, unpriced: 0 });
    m.runs.add(r.run); m.requests++; m.in += r.in || 0; m.out += r.out || 0; m.thinking += r.thinking || 0;
    if (r.cost == null && r.provider !== 'lmstudio') m.unpriced++; else m.cost += r.cost || 0;
    const u = (byRun[r.run] ||= { run: r.run, model: r.model, provider: r.provider, doc: r.doc, t: r.t, requests: 0, in: 0, out: 0, cost: 0 });
    u.requests++; u.in += r.in || 0; u.out += r.out || 0; u.cost += r.cost || 0;
  }
  const models = Object.values(byModel).map((m) => ({ ...m, runs: m.runs.size, free: !!rateOf(m.model, { table: prices })?.free, perRun: m.runs.size ? m.cost / m.runs.size : 0 }));
  const runs = Object.values(byRun).sort((a, b) => (a.t < b.t ? 1 : -1));
  const tin = rows.reduce((s, r) => s + (r.in || 0), 0), tout = rows.reduce((s, r) => s + (r.out || 0), 0), tcache = rows.reduce((s, r) => s + (r.cached || 0), 0);
  const whatIf = Object.keys(prices).map((k) => ({ model: k, cost: costOf(k, tin, tout, { table: prices, cached: tcache }), perRun: runs.length ? costOf(k, tin / runs.length, tout / runs.length, { table: prices, cached: tcache / runs.length }) : null, free: !!prices[k].free })).sort((a, b) => a.cost - b.cost);
  return { models, runs: runs.slice(0, 50), totals: { runs: runs.length, requests: rows.length, in: tin, cached: tcache, out: tout, cost: models.reduce((s, m) => s + m.cost, 0) }, whatIf };
}
