// The agent loop (mcp/agent.js) end to end against a fake OpenAI-compatible model that plays a scripted agent:
// key header, Gemini-safe tool schemas, renders sent back as images, token counting and cost.
//   node tools/agent-smoke.mjs     (no network, no API key; npm run test:agent)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runAgent, listModels, USAGE_FILE } from '../mcp/agent.js';
import { costOf, rateOf } from '../mcp/prices.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.env.RF_LOGS ||= path.join(root, 'out', 'test-logs'); // tests never write into the real call log
const DOC = 'zz_agent_smoke';
let fail = 0;
const ok = (c, m, d = '') => { if (!c) { fail++; console.log('FAIL', m, String(d).slice(0, 300)); } else console.log('ok  ', m); };

const seen = { auth: [], bad: [], images: 0, tools: 0, keys: new Set(), maxChars: 0 };
const SCRIPT = [
  { tool: 'new_model', args: { doc: DOC, type: 'humanoid' } },
  { tool: 'apply_ops', args: { doc: DOC, ops: [{ op: 'gesture', kind: 'wave', into: 'walk' }, { op: 'footprints', into: 'walk' }] } },
  { tool: 'render', args: { doc: DOC, clip: 'walk', t: 0.5 } },
  { text: 'A humanoid that walks, waves and leaves footprints.' },
];
const walk = (s, at) => { if (!s || typeof s !== 'object') return; for (const k of Object.keys(s)) if (['additionalProperties', '$schema', 'default', 'anyOf', 'oneOf'].includes(k)) seen.bad.push(`${at}.${k}`); for (const [k, v] of Object.entries(s.properties || {})) walk(v, `${at}.${k}`); if (s.items) walk(s.items, `${at}[]`); };
const mock = http.createServer((req, res) => {
  let b = ''; req.on('data', (d) => (b += d)); req.on('end', () => {
    const send = (c, j) => { res.writeHead(c, { 'content-type': 'application/json' }); res.end(JSON.stringify(j)); };
    if (req.url.endsWith('/models')) return send(200, { data: [{ id: 'models/gemini-3.5-flash-lite' }, { id: 'models/gemini-embedding-2' }, { id: 'models/gemini-3.8-flash-tts' }] });
    const j = JSON.parse(b);
    seen.auth.push(req.headers.authorization || ''); seen.tools = j.tools.length;
    for (const m of j.messages) for (const k of Object.keys(m)) seen.keys.add(k);
    seen.maxChars = Math.max(seen.maxChars, JSON.stringify(j.messages).length);
    for (const t of j.tools) walk(t.function.parameters, t.function.name);
    seen.images = j.messages.filter((m) => Array.isArray(m.content) && m.content.some((c) => c.type === 'image_url' && /^data:image\//.test(c.image_url.url))).length;
    const step = j.messages.filter((m) => m.role === 'assistant').length, s = SCRIPT[Math.min(step, SCRIPT.length - 1)];
    const usage = { prompt_tokens: 1000, completion_tokens: 50, total_tokens: 1080, completion_tokens_details: { reasoning_tokens: 30 } };
    if (s.text) return send(200, { choices: [{ message: { role: 'assistant', content: s.text } }], usage });
    send(200, { choices: [{ message: { role: 'assistant', content: '', tool_calls: [{ id: `c${step}`, type: 'function', function: { name: s.tool, arguments: JSON.stringify(s.args) } }] } }], usage });
  });
});
await new Promise((r) => mock.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${mock.address().port}/v1`;

const ledgerBefore = fs.existsSync(USAGE_FILE) ? fs.readFileSync(USAGE_FILE, 'utf8') : null;
try {
  const models = await listModels('gemini', { key: 'k', base });
  ok(models.models.length === 1 && models.models[0] === 'gemini-3.5-flash-lite', `model list keeps chat models only (${models.models.join(', ')})`);
  ok(/API key/.test(await runAgent({ provider: 'gemini', model: 'x', task: 't', doc: DOC }).catch((e) => e.message)), 'gemini without a key is refused before any request');
  const events = [];
  const v = await runAgent({ provider: 'gemini', base, key: 'secret-smoke-key', model: 'gemini-3.5-flash-lite', doc: DOC, task: 'walks, waves, footprints', steps: 6, fresh: true, log: path.join(root, 'out', 'agent-logs', `${DOC}.md`), onEvent: (e) => events.push(e) });
  ok(seen.auth.length === 5 && seen.auth.every((a) => a === 'Bearer secret-smoke-key'), `the key goes as a Bearer header on every request (${seen.auth.length}: 4 steps + the self-review)`);
  ok(events.some((e) => e.type === 'note' && /check its work/.test(e.text)), 'before finishing, the model is asked to check its work against the task');
  ok(!seen.bad.length && seen.tools > 5, `tool schemas are Gemini-safe (${seen.tools} tools${seen.bad.length ? `; bad: ${seen.bad.slice(0, 4).join(', ')}` : ''})`);
  ok(seen.images === 1, 'the render goes back to the model as an image');
  ok(v.calls === 3 && v.errors === 0 && /score (9\d|100)/.test(v.check), `three tool calls, no errors, the model checks out (${v.check.split('\n')[0]})`, JSON.stringify(v));
  ok(v.tokens.in === 5000 && v.tokens.out === 400 && v.tokens.thinking === 150, `tokens counted: ${v.tokens.in} in, ${v.tokens.out} out incl. ${v.tokens.thinking} thinking`);
  const want = costOf('gemini-3.5-flash-lite', 5000, 400);
  ok(Math.abs(v.cost - want) < 1e-12 && v.free === true, `cost $${v.cost.toFixed(5)} at $${rateOf('gemini-3.5-flash-lite').in}/$${rateOf('gemini-3.5-flash-lite').out} per 1M (free tier noted)`);
  ok(events.some((e) => e.type === 'usage') && events.at(-1).type === 'done', 'events: usage after each request, done at the end');
  ok([...seen.keys].every((k) => ['role', 'content', 'tool_calls', 'tool_call_id'].includes(k)), `only API fields go on the wire (${[...seen.keys].join(', ')})`);
  // a tiny context budget forces the trim: older replies shrink in one go, the run still completes
  const ev2 = [];
  const v2 = await runAgent({ provider: 'gemini', base, key: 'secret-smoke-key', model: 'gemini-3.5-flash-lite', doc: DOC, task: 'walks, waves, footprints', steps: 6, fresh: true, ctx: 2500, log: path.join(root, 'out', 'agent-logs', `${DOC}.md`), onEvent: (e) => ev2.push(e) });
  ok(v2.compactions >= 1 && ev2.some((e) => e.type === 'note' && /shortened older replies/.test(e.text)) && v2.calls === 3, `a small context budget shortens older replies (${v2.compactions} trims) and the run completes`);
  const { liteGuide } = await import('../mcp/lite.js');
  ok(liteGuide({ ops: ['add_shape', 'add_solid'] }).text.length < 1400 && liteGuide({ ops: ['add_shape'] }).text.length < 3500 && liteGuide({ ops: ['add_shape'], level: 'full' }).text.length > 3500, 'guide: several ops light, one op medium, full on request');
  const logText = fs.readFileSync(path.join(root, 'out', 'agent-logs', `${DOC}.md`), 'utf8'), ledger = fs.readFileSync(USAGE_FILE, 'utf8');
  ok(!logText.includes('secret-smoke-key') && !ledger.includes('secret-smoke-key'), 'the key is in neither the log nor the usage ledger');
} finally {
  mock.close();
  // leave the ledger as it was, and no test docs behind
  if (ledgerBefore == null) fs.rmSync(USAGE_FILE, { force: true }); else fs.writeFileSync(USAGE_FILE, ledgerBefore);
  for (const f of [path.join(root, 'models', `${DOC}.rig.json`), path.join(root, 'out', `${DOC}.glb`), path.join(root, 'out', 'agent-logs', `${DOC}.md`)]) fs.rmSync(f, { force: true });
}
console.log(fail ? `${fail} FAILED` : 'all ok');
process.exit(fail ? 1 : 0);
