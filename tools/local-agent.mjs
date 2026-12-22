// A chat model drives rig-forge over MCP: LM Studio (or any OpenAI-compatible local endpoint) or Google Gemini.
// The same loop runs behind the viewer's Agent panel (mcp/agent.js). It is also the test of the lite profile.
//   node tools/local-agent.mjs --model=qwen3.5-4b --doc=la_cart --task="a four-wheeled cart with a turret"
//   node tools/local-agent.mjs --provider=gemini --model=gemini-3.5-flash-lite --doc=gx_goblin --task="..."
//        (key: --key=... or the GEMINI_API_KEY environment variable)
//   node tools/local-agent.mjs --usage        token and cost totals per model, from data/agent-usage.jsonl
//   options: --profile=lite|full  --steps=40  --url=<base>  --ctx=<chars of history kept>  --temp=0.3  --vision=0|1
//            --log=out/agent-logs/<doc>.md  --fresh (delete the doc first)
// Prints one line per tool call, then the verdict (tokens, cost, check). The log holds the whole conversation.
import { runAgent, usageSummary, PROVIDERS } from '../mcp/agent.js';

const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : process.argv.includes(`--${k}`) ? true : d; };
const usd = (x) => (x == null ? 'no price' : x < 0.01 ? `$${x.toFixed(5)}` : `$${x.toFixed(3)}`);

if (arg('usage', false)) {
  const s = usageSummary();
  console.log(`${s.totals.runs} runs, ${s.totals.requests} requests, ${s.totals.in} in / ${s.totals.out} out tokens, ${usd(s.totals.cost)} at paid rates`);
  for (const m of s.models) console.log(`  ${m.model.padEnd(32)} runs ${String(m.runs).padStart(3)}  requests ${String(m.requests).padStart(4)}  in ${String(m.in).padStart(9)}  out ${String(m.out).padStart(8)}  ${usd(m.cost)}${m.free ? ' (free tier: $0)' : ''}`);
  process.exit(0);
}

const provider = arg('provider', 'lmstudio');
if (!PROVIDERS[provider]) { console.error(`--provider: one of ${Object.keys(PROVIDERS).join(', ')}`); process.exit(1); }
const key = arg('key', process.env.GEMINI_API_KEY || '');
const vision = arg('vision', null);
const v = await runAgent({
  provider, key: typeof key === 'string' ? key : '', base: arg('url', undefined),
  model: arg('model', provider === 'gemini' ? 'gemini-3.5-flash-lite' : 'qwen3.5-4b'),
  doc: arg('doc', 'la_test'), task: arg('task', 'a small four-wheeled cart'), profile: arg('profile', undefined),
  steps: Number(arg('steps', 40)), ctx: arg('ctx', null) ? Number(arg('ctx')) : undefined, temp: Number(arg('temp', 0.3)),
  vision: vision == null ? undefined : vision === '1' || vision === true, fresh: !!arg('fresh', false), log: arg('log', undefined),
  onEvent(e) {
    if (e.type === 'call') console.log(`step ${e.step}: ${e.tool} ${JSON.stringify(e.args).slice(0, 140)} -> ${e.err ? 'ERROR ' : ''}${e.text.split('\n')[0].slice(0, 120)}`);
    else if (e.type === 'say' && e.text) console.log(`step ${e.step}: says: ${e.text.slice(0, 200).replace(/\n/g, ' ')}`);
    else if (e.type === 'note') console.log(`  (${e.text})`);
  },
}).catch((e) => { console.error(e.message); process.exit(1); });
console.log(`\ncalls ${v.calls} (${Object.entries(v.byTool).map(([k, n]) => `${k} ${n}`).join(', ')}), errors ${v.errors}, ${v.requests} requests, model time ${v.modelSeconds} s, wall ${v.wallSeconds} s, exported ${v.exported}`);
console.log(`tokens: ${v.tokens.in} in, ${v.tokens.out} out (${v.tokens.thinking} thinking); cost ${provider === 'lmstudio' ? '$0 (local)' : `${usd(v.cost)}${v.free ? ' at paid rates (free tier: $0)' : ''}`}`);
if (v.failure) console.log(`stopped: ${v.failure}`);
console.log(`${v.check}\nlog: ${v.log}`);
process.exit(0);
