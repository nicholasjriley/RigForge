# Builds docs/gestures/gallery.html: one card per gesture kind with its best render (WebP, embedded), the caption the
# render reviewer wrote, the kind's summary and its example op.
#   python tools/gestures/gallery.py <manifest.json>
# manifest: {"kinds": [{"family", "kind", "png", "caption", "verdict", "summary", "example"}], "families": {name: blurb},
#            "stats": {...}}
import base64, io, json, sys, html, os
from PIL import Image

man = json.load(open(sys.argv[1], encoding='utf-8'))
out = os.path.join(os.path.dirname(__file__), '..', '..', 'docs', 'gestures', 'gallery.html')

def thumb(p):
    if not p or not os.path.exists(p):
        return None
    im = Image.open(p).convert('RGB')
    im.thumbnail((480, 400))
    b = io.BytesIO()
    im.save(b, 'WEBP', quality=72, method=5)
    return 'data:image/webp;base64,' + base64.b64encode(b.getvalue()).decode()

FAM_ORDER = list(man['families'].keys())
cards = []
missing = []
for k in man['kinds']:
    src = thumb(k.get('png'))
    if not src:
        missing.append(k['kind'])
    ex = json.dumps(k.get('example') or {'op': 'gesture', 'kind': k['kind']}, separators=(', ', ': '))
    flag = '' if k.get('verdict', 'good') == 'good' else f'<span class="flag" title="the render reviewer still had reservations">{html.escape(k["verdict"])}</span>'
    img = f'<img src="{src}" alt="{html.escape(k["kind"])}: {html.escape(k.get("caption", ""))}" loading="lazy" width="480" height="400">' if src else '<div class="noimg">no render</div>'
    cards.append(f'''<article class="card" data-fam="{k["family"]}" data-text="{html.escape((k["kind"] + " " + k.get("summary", "") + " " + k.get("caption", "")).lower())}">
  <figure>{img}</figure>
  <div class="meta">
    <div class="row"><h3><code>{html.escape(k["kind"])}</code></h3><span class="fam f-{k["family"]}">{k["family"]}</span>{flag}</div>
    <p class="cap">{html.escape(k.get("caption", ""))}</p>
    <p class="sum">{html.escape(k.get("summary", ""))}</p>
    <div class="ex"><code>{html.escape(ex)}</code><button type="button" class="copy" data-copy="{html.escape(ex)}" aria-label="Copy the op for {html.escape(k["kind"])}">Copy</button></div>
  </div>
</article>''')

chips = ''.join(f'<button type="button" class="chip f-{f}" data-f="{f}" aria-pressed="false">{f} <span>{sum(1 for k in man["kinds"] if k["family"] == f)}</span></button>' for f in FAM_ORDER)
blurbs = ''.join(f'<li><b class="f-{f}">{f}</b> {html.escape(b)}</li>' for f, b in man['families'].items())
st = man.get('stats', {})

page = f'''<title>Rig Forge Gestures</title>
<meta name="claude:viewport-fit-sides" content="cover">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Archivo:wght@500;700;800&family=IBM+Plex+Sans:wght@400;500&family=IBM+Plex+Mono:wght@400;500&display=swap">
<style>
/* layout: a contact sheet of rendered frames, one per gesture kind, filterable by family */
:root {{
  --bg: #eef1f4; --panel: #ffffff; --ink: #17202b; --muted: #556170; --line: #d5dbe2; --accent: #2f6fd6;
  --f-acting: #b5476b; --f-goblin: #5f8a2b; --f-mech: #6b6f78; --f-ground: #9a6a2f; --f-fluids: #2f7fb5; --f-organic: #8a4fb0; --f-air: #c0532c;
  --display: "Archivo", "Helvetica Neue", Arial, sans-serif; --body: "IBM Plex Sans", system-ui, sans-serif; --mono: "IBM Plex Mono", ui-monospace, Consolas, monospace;
}}
@media (prefers-color-scheme: dark) {{ :root:not([data-theme="light"]) {{
  --bg: #121820; --panel: #1a222d; --ink: #e6ebf1; --muted: #9aa6b4; --line: #2a3542; --accent: #7aa8f0;
  --f-acting: #e07a9b; --f-goblin: #9cc65d; --f-mech: #aab0bb; --f-ground: #d6a464; --f-fluids: #6db6e6; --f-organic: #c08ae0; --f-air: #ee8a62; color-scheme: dark; }} }}
:root[data-theme="dark"] {{
  --bg: #121820; --panel: #1a222d; --ink: #e6ebf1; --muted: #9aa6b4; --line: #2a3542; --accent: #7aa8f0;
  --f-acting: #e07a9b; --f-goblin: #9cc65d; --f-mech: #aab0bb; --f-ground: #d6a464; --f-fluids: #6db6e6; --f-organic: #c08ae0; --f-air: #ee8a62; color-scheme: dark; }}
* {{ box-sizing: border-box; }}
body {{ background: var(--bg); color: var(--ink); font: 15px/1.5 var(--body); padding-left: max(16px, env(safe-area-inset-left, 0px)); padding-right: max(16px, env(safe-area-inset-right, 0px)); padding-block: 0 48px; }}
.wrap {{ max-width: 1280px; margin: 0 auto; }}
header {{ padding-block: 40px 20px; display: grid; gap: 14px; }}
h1 {{ font: 800 clamp(30px, 5vw, 52px)/1.02 var(--display); letter-spacing: -0.02em; margin: 0; text-wrap: balance; }}
.lede {{ max-width: 68ch; color: var(--muted); margin: 0; font-size: 16px; }}
.lede code, .ex code {{ font-family: var(--mono); }}
.stats {{ display: flex; flex-wrap: wrap; gap: 8px 22px; font: 500 13px var(--mono); color: var(--muted); font-variant-numeric: tabular-nums; }}
.stats b {{ color: var(--ink); font-weight: 500; }}
.fams {{ list-style: none; padding: 0; margin: 6px 0 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 6px 24px; font-size: 13.5px; color: var(--muted); }}
.fams b {{ font: 600 12px var(--mono); text-transform: uppercase; letter-spacing: .06em; margin-right: 6px; }}
.tools {{ position: sticky; top: env(safe-area-inset-top, 0px); z-index: 5; background: var(--bg); display: flex; flex-wrap: wrap; gap: 8px; align-items: center; padding-block: 12px; border-bottom: 1px solid var(--line); margin-bottom: 18px; }}
body::before {{ content: ""; position: fixed; inset: 0 0 auto; height: env(safe-area-inset-top, 0px); z-index: 10; background: var(--bg); }}
.chip {{ font: 500 13px var(--mono); border: 1px solid var(--line); background: var(--panel); color: var(--ink); border-radius: 999px; padding: 5px 12px; cursor: pointer; }}
.chip span {{ color: var(--muted); margin-left: 4px; }}
.chip[aria-pressed="true"] {{ border-color: currentColor; box-shadow: inset 0 0 0 1px currentColor; }}
.chip:focus-visible, .copy:focus-visible, #q:focus-visible {{ outline: 2px solid var(--accent); outline-offset: 2px; }}
#q {{ flex: 1 1 200px; min-width: 0; font: 14px var(--body); padding: 7px 12px; border: 1px solid var(--line); border-radius: 8px; background: var(--panel); color: var(--ink); }}
.count {{ font: 13px var(--mono); color: var(--muted); }}
.grid {{ display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 290px), 1fr)); gap: 18px; }}
.card {{ background: var(--panel); border: 1px solid var(--line); border-radius: 10px; overflow: hidden; display: flex; flex-direction: column; min-width: 0; }}
.card figure {{ margin: 0; background: #1b2330; aspect-ratio: 6 / 5; }}
.card img {{ display: block; width: 100%; height: 100%; object-fit: cover; max-width: 100%; }}
.noimg {{ display: grid; place-items: center; height: 100%; color: #8894a3; font: 13px var(--mono); }}
.meta {{ padding: 12px 14px 14px; display: grid; gap: 6px; min-width: 0; }}
.row {{ display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }}
h3 {{ margin: 0; font: 600 16px var(--mono); }}
.fam {{ font: 500 11px var(--mono); text-transform: uppercase; letter-spacing: .07em; }}
.f-acting {{ color: var(--f-acting); }} .f-goblin {{ color: var(--f-goblin); }} .f-mech {{ color: var(--f-mech); }} .f-ground {{ color: var(--f-ground); }}
.f-fluids {{ color: var(--f-fluids); }} .f-organic {{ color: var(--f-organic); }} .f-air {{ color: var(--f-air); }}
.flag {{ font: 500 11px var(--mono); color: var(--muted); border: 1px dashed var(--line); border-radius: 4px; padding: 0 6px; }}
.cap {{ margin: 0; font-size: 14px; }}
.sum {{ margin: 0; font-size: 13px; color: var(--muted); }}
.ex {{ display: flex; gap: 8px; align-items: flex-start; margin-top: 2px; }}
.ex code {{ flex: 1; min-width: 0; font-size: 11.5px; color: var(--muted); overflow-wrap: anywhere; background: var(--bg); border-radius: 6px; padding: 6px 8px; }}
.copy {{ font: 500 12px var(--mono); border: 1px solid var(--line); background: var(--panel); color: var(--ink); border-radius: 6px; padding: 5px 9px; cursor: pointer; }}
footer {{ margin-top: 36px; color: var(--muted); font-size: 13px; max-width: 80ch; }}
@media (prefers-reduced-motion: no-preference) {{ .card {{ transition: transform .15s ease; }} .card:hover {{ transform: translateY(-2px); }} }}
</style>
<div class="wrap">
<header>
  <h1>Rig Forge gestures</h1>
  <p class="lede">One word, finished motion. <code>{{op:'gesture', kind:'drip', from:'tap.tail'}}</code> finds the bones by role, adds the little effect rigs it needs, and solves the timing, contacts and physics, so a small local model gets what a big model would hand-write. Every frame below is a render of a kind's default demo.</p>
  <div class="stats">{''.join(f'<span><b>{html.escape(str(v))}</b> {html.escape(k)}</span>' for k, v in st.items())}</div>
  <ul class="fams">{blurbs}</ul>
</header>
<div class="tools" role="search">
  {chips}
  <input id="q" type="search" placeholder="Search kinds: steam, footprints, goblin..." aria-label="Search kinds">
  <span class="count" id="count"></span>
</div>
<main class="grid" id="grid">
{''.join(cards)}
</main>
<footer>Renders from the Rig Forge viewer at the kind's most telling moment. Kinds marked with a note still had reviewer reservations after the fix round; the family write-ups in <code>docs/gestures/</code> say what. The full catalogue with every param is <code>docs/GESTURES.md</code>.</footer>
</div>
<script>
(() => {{
  const cards = [...document.querySelectorAll('.card')], chips = [...document.querySelectorAll('.chip')], q = document.getElementById('q'), count = document.getElementById('count');
  let fam = null;
  const apply = () => {{
    const s = q.value.trim().toLowerCase(); let n = 0;
    for (const c of cards) {{ const on = (!fam || c.dataset.fam === fam) && (!s || c.dataset.text.includes(s)); c.hidden = !on; if (on) n++; }}
    count.textContent = n + ' of ' + cards.length;
    for (const ch of chips) ch.setAttribute('aria-pressed', String(ch.dataset.f === fam));
  }};
  const fromHash = () => {{ const h = location.hash.slice(1); fam = chips.some((c) => c.dataset.f === h) ? h : null; apply(); }};
  chips.forEach((ch) => ch.addEventListener('click', () => {{ const f = fam === ch.dataset.f ? null : ch.dataset.f; location.hash = f || ''; if (!f) {{ fam = null; apply(); }} }}));
  q.addEventListener('input', apply);
  addEventListener('hashchange', fromHash);
  document.getElementById('grid').addEventListener('click', async (e) => {{
    const b = e.target.closest('.copy'); if (!b) return;
    try {{ await navigator.clipboard.writeText(b.dataset.copy); b.textContent = 'Copied'; }}
    catch {{ const r = document.createRange(); r.selectNodeContents(b.previousElementSibling); const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r); b.textContent = 'Selected'; }}
    setTimeout(() => (b.textContent = 'Copy'), 1400);
  }});
  fromHash();
}})();
</script>
'''
open(out, 'w', encoding='utf-8', newline='\n').write(page)
print(f'{out}: {len(cards)} cards, {round(len(page) / 1e6, 2)} MB', ('missing renders: ' + ', '.join(missing)) if missing else '')
