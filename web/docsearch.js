// The Models list and its Find box. Two kinds of entry: Rig Forge docs (models/<name>.rig.json, built by the server
// when opened) and exported GLB files (the server's out/ folder, shown as they are). An entry's key is its doc name, or
// 'glb:<file>' for a GLB. The search filters as you type: every word typed must appear in the name ("mbt 2076" finds
// mm_mbt_2076); best matches first (exact name, then names starting with it, then a word of the name starting with it,
// then anywhere), newest first within each. Enter opens the top match, Esc clears, "/" anywhere jumps to the box.

const $ = (id) => document.getElementById(id);
let all = [];       // [{ key, name, kind: 'doc' | 'glb' }], newest first within each kind
let current = '';   // the key of what the viewer shows ('' = something not in the list: a dropped file)
let onPick = null;

const words = (q) => q.toLowerCase().split(/[\s_\-.]+/).filter(Boolean);
function rank(name, q, ws) {
  const n = name.toLowerCase();
  if (!ws.every((w) => n.includes(w))) return -1;
  const flat = q.toLowerCase().trim().replace(/[\s\-.]+/g, '_');
  if (n === flat) return 0;
  if (n.startsWith(flat) || n.startsWith(ws[0])) return 1;
  if (ws.every((w) => n.split(/[_\-.]+/).some((part) => part.startsWith(w)))) return 2;
  return 3;
}

export function matches(q) {
  const ws = words(q);
  if (!ws.length) return all.slice();
  return all.map((e, i) => ({ e, i, r: rank(e.name, q, ws) })).filter((m) => m.r >= 0)
    .sort((a, b) => a.r - b.r || a.i - b.i).map((m) => m.e);
}

function draw() {
  const sel = $('doc'), q = $('docq').value, list = matches(q), searching = !!words(q).length;
  const opt = (e, on) => { const o = document.createElement('option'); o.textContent = e.name; o.value = e.key; o.selected = on; o.title = e.kind === 'glb' ? `${e.name}.glb: an exported file, shown as it is` : `${e.name}.rig.json: a Rig Forge doc, built when opened`; return o; };
  const frag = document.createDocumentFragment();
  // while searching, the entry on show stays at the top so the list never claims another one is open
  const cur = all.find((e) => e.key === current);
  if (searching && cur && !list.includes(cur)) {
    frag.append(opt(cur, true));
    const sep = document.createElement('option'); sep.disabled = true;
    sep.textContent = list.length ? `── ${list.length} match${list.length === 1 ? '' : 'es'} ──` : '── no matches ──';
    frag.append(sep);
  }
  for (const [kind, label] of [['doc', 'Rig Forge docs (.rig.json)'], ['glb', 'Exported files (.glb)']]) {
    const some = list.filter((e) => e.kind === kind);
    if (!some.length) continue;
    const g = document.createElement('optgroup'); g.label = `${label} · ${some.length}`;
    for (const e of some) g.append(opt(e, e.key === current));
    frag.append(g);
  }
  sel.replaceChildren(frag);
  const c = $('docqn'), docs = all.filter((e) => e.kind === 'doc').length, glbs = all.length - docs;
  c.textContent = searching ? `${list.length} of ${all.length}` : `${docs} docs${glbs ? ` · ${glbs} glb` : ''}`;
  c.classList.toggle('none', searching && !list.length);
  sel.querySelector('option:checked')?.scrollIntoView?.({ block: 'nearest' });
}

// docs: [{name}] (newest first, /api/docs); glbs: [{name, file}] (/api/glbs); pick(key)
export function initDocSearch({ docs, glbs = [], doc, pick }) {
  all = [...docs.map((d) => ({ key: d.name, name: d.name, kind: 'doc' })), ...glbs.map((g) => ({ key: 'glb:' + g.file, name: g.name, kind: 'glb' }))];
  current = doc || ''; onPick = pick;
  const q = $('docq'), sel = $('doc');
  q.addEventListener('input', draw);
  q.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); const top = matches(q.value)[0]; if (top && top.key !== current) onPick(top.key); }
    else if (e.key === 'Escape') { if (q.value) { q.value = ''; draw(); } else q.blur(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); sel.focus(); }
  });
  // (arrowing through the list opens the entry you stop on, not every one passed: each doc opened starts a build)
  let keyAt = 0, timer = 0;
  sel.addEventListener('keydown', () => { keyAt = performance.now(); });
  sel.addEventListener('change', () => {
    clearTimeout(timer);
    const go = () => { if (sel.value && sel.value !== current) onPick(sel.value); };
    if (performance.now() - keyAt < 200) timer = setTimeout(go, 400); else go();
  });
  addEventListener('keydown', (e) => {
    if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable) return;
    e.preventDefault(); q.focus(); q.select();
  });
  draw();
}

// the viewer opened `key` (from the list, a search, a reload): mark it, add a doc that is new. '' = not in the list
export function show(key) {
  if (key && !key.startsWith('glb:') && !all.some((e) => e.key === key)) all.unshift({ key, name: key, kind: 'doc' });
  current = key || '';
  if ($('docq')) draw();
}

export const names = () => all.filter((e) => e.kind === 'doc').map((e) => e.name);
