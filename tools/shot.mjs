// node tools/shot.mjs <doc> [out.png] [key=value ...]   e.g. mode=weights bone=lowerArm.L clip=walk t=0.3 views=1 labels=1
// Needs the server on RF_PORT (default 8480).
import { render } from '../core/render.js';
const [doc, out, ...kv] = process.argv.slice(2);
const o = Object.fromEntries(kv.map((s) => s.split('=')));
if (o.views) o.views = Number(o.views);
const r = await render(Number(process.env.RF_PORT || 8480), doc, { ...o, out: out && out.endsWith('.png') ? out : undefined, labels: o.labels === '1' });
console.log(r.path);
