// Side-panel helpers for the viewer (web/view.js): status toasts, the help card, screenshots, the Materials list, the
// Blend shapes sliders and opening files (Open file… and drag-and-drop anywhere on the page). Nothing here runs in
// headless renders (hud=0).
const $ = (id) => document.getElementById(id);

// ---- a one-line status at the top of the view (error: stays until the next one or a click)
let toastTimer = 0;
export function toast(text, { error = false, ms = 3500 } = {}) {
  const t = $('toast');
  clearTimeout(toastTimer);
  if (!text) { t.hidden = true; return; }
  t.textContent = text; t.className = 'chrome' + (error ? ' error' : ''); t.hidden = false;
  if (!error) toastTimer = setTimeout(() => (t.hidden = true), ms);
}

// ---- help card: ? opens it, Esc or a click outside closes it
export function initHelp() {
  const h = $('help'), open = (v) => { h.hidden = !v; if (v) $('helpclose').focus(); };
  $('helpbtn').onclick = () => open(h.hidden);
  $('helpclose').onclick = () => open(false);
  h.addEventListener('click', (e) => { if (e.target === h) open(false); });
  return { toggle: () => open(h.hidden), close: () => open(false), get open() { return !h.hidden; } };
}

// ---- screenshot: the 3D view and its labels in one PNG, downloaded as <name>.png
export function screenshot(canvas, labels, name) {
  const out = document.createElement('canvas');
  out.width = canvas.width; out.height = canvas.height;
  const g = out.getContext('2d');
  g.drawImage(canvas, 0, 0); g.drawImage(labels, 0, 0, out.width, out.height);
  out.toBlob((b) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(b); a.download = `${(name || 'rig-forge').replace(/[^\w.-]+/g, '_')}.png`;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    toast(`Saved ${a.download} (${out.width} × ${out.height})`);
  }, 'image/png');
}

// ---- Materials: one row per material (by name) with its colour, finish and texture maps. Hover lights up the meshes
// that use it; a texture thumbnail opens the image full size.
const MAPS = [['map', 'base'], ['normalMap', 'normal'], ['roughnessMap', 'rough'], ['metalnessMap', 'metal'], ['aoMap', 'AO'], ['emissiveMap', 'glow']];
function texThumb(tex, label) {
  const a = document.createElement('a'), img = tex.image;
  a.href = '#'; a.title = `${label} texture${img?.width ? `, ${img.width} × ${img.height}` : ''}: click to open full size`;
  try {
    const c = document.createElement('canvas'); c.width = c.height = 68;
    c.getContext('2d').drawImage(img, 0, 0, 68, 68);
    a.style.backgroundImage = `url(${c.toDataURL()})`;
  } catch {}
  a.onclick = (e) => {
    e.preventDefault();
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
    c.getContext('2d').drawImage(img, 0, 0);
    c.toBlob((b) => window.open(URL.createObjectURL(b), '_blank'));
  };
  const s = document.createElement('span'); s.textContent = label; a.append(s);
  return a;
}
export function fillMaterials(model, { highlight }) {
  const groups = new Map();
  model.traverse((o) => {
    if (!o.isMesh || o.userData.gizmo || o.userData.wire || o.userData.look) return;
    const m = o.material, sf = m.userData.surface || {}, key = m.name || '(unnamed)';
    if (!groups.has(key)) groups.set(key, { name: key, meshes: [], m, sf, vcol: false, tris: 0 });
    const gr = groups.get(key); gr.meshes.push(o); if (o.userData.hadColor) gr.vcol = true;
    const g = o.geometry; gr.tris += (g.index ? g.index.count : g.attributes.position.count) / 3;
  });
  const box = $('mats'); box.innerHTML = '';
  const list = [...groups.values()].sort((a, b) => b.tris - a.tris);
  $('matsum').textContent = list.length ? String(list.length) : '';
  for (const gr of list) {
    const { m, sf } = gr, row = document.createElement('div'); row.className = 'mat';
    const sw = document.createElement('div'); sw.className = 'sw';
    const hex = '#' + m.color.getHexString();
    sw.style.background = sf.map ? '' : gr.vcol && hex === '#ffffff' ? 'conic-gradient(#d95f5f, #d9c45f, #5fd97a, #5f9ed9, #b05fd9, #d95f5f)' : hex;
    if (sf.map) { try { const c = document.createElement('canvas'); c.width = c.height = 22; c.getContext('2d').drawImage(sf.map.image, 0, 0, 22, 22); sw.style.backgroundImage = `url(${c.toDataURL()})`; } catch {} }
    const nm = document.createElement('div'); nm.className = 'nm'; nm.textContent = gr.name;
    const finish = [sf.metalnessMap ? 'metal from texture' : sf.metalness >= 0.5 ? 'metal' : null, sf.roughnessMap ? 'rough from texture' : `rough ${(+sf.roughness).toFixed(2)}`, sf.glass ? `see-through ${Math.round(sf.opacity * 100)}%` : null, sf.emissive && sf.emissive.getHex() ? 'glows' : null, gr.vcol ? 'vertex colours' : null].filter(Boolean);
    const pr = document.createElement('div'); pr.className = 'pr';
    pr.textContent = `${finish.join(' · ')} · ${gr.meshes.length} mesh${gr.meshes.length === 1 ? '' : 'es'}, ${gr.tris >= 1e4 ? (gr.tris / 1000).toFixed(1) + 'k' : Math.round(gr.tris)} tris`;
    row.append(sw, nm, pr);
    const maps = MAPS.filter(([k]) => (k === 'normalMap' ? m.normalMap : sf[k]));
    if (maps.length) {
      const mp = document.createElement('div'); mp.className = 'maps';
      const seen = new Set();
      for (const [k, label] of maps) { const t = k === 'normalMap' ? m.normalMap : sf[k]; if (seen.has(t)) continue; seen.add(t); mp.append(texThumb(t, label)); }
      row.append(mp);
    }
    row.title = `${gr.name}: colour ${hex}${sf.map ? ', base colour from a texture' : ''}`;
    row.onmouseenter = () => highlight(gr.meshes); row.onmouseleave = () => highlight(null);
    box.append(row);
  }
  if (!list.length) box.textContent = 'No materials.';
}

// ---- Blend shapes (morph targets): a slider per name; set(name, weight) applies it on every mesh that has it
export function fillMorphs(model, current, set) {
  const names = new Set();
  model.traverse((o) => { if (o.morphTargetDictionary) for (const k of Object.keys(o.morphTargetDictionary)) names.add(k); });
  $('morphsec').hidden = !names.size; $('morphsum').textContent = names.size ? String(names.size) : '';
  const box = $('morphs'); box.innerHTML = '';
  for (const k of names) {
    const row = document.createElement('label'); row.className = 'morph';
    const n = document.createElement('span'); n.textContent = k; n.title = k;
    const r = document.createElement('input'); r.type = 'range'; r.min = 0; r.max = 1; r.step = 0.01; r.value = current[k] ?? 0; r.setAttribute('aria-label', k);
    const out = document.createElement('output'); out.textContent = (+r.value).toFixed(2);
    r.oninput = () => { out.textContent = (+r.value).toFixed(2); set(k, +r.value); };
    row.append(n, r, out); box.append(row);
  }
  $('morphzero').onclick = () => { for (const r of box.querySelectorAll('input')) { r.value = 0; r.dispatchEvent(new Event('input')); } };
}

// ---- opening files: Open file… and drops anywhere on the page. A .rig.json goes to the server to build (not saved);
// a .glb or a .gltf with its data inside is shown as it is. open({kind:'doc', name, doc} | {kind:'glb', name, data})
export function initOpen(open) {
  const pick = $('filepick'), drop = $('drop');
  const take = async (file) => {
    if (!file) return;
    const lower = file.name.toLowerCase();
    try {
      if (lower.endsWith('.glb')) return await open({ kind: 'glb', name: file.name, data: await file.arrayBuffer(), bytes: file.size });
      if (lower.endsWith('.json') || lower.endsWith('.gltf')) {
        const text = await file.text();
        let j; try { j = JSON.parse(text); } catch { throw new Error(`${file.name} is not valid JSON`); }
        if (Array.isArray(j.ops)) return await open({ kind: 'doc', name: file.name.replace(/\.rig\.json$|\.json$/i, ''), doc: j });
        if (j.asset) {
          if ((j.buffers || []).some((b) => b.uri && !b.uri.startsWith('data:'))) throw new Error(`${file.name} keeps its data in separate files: export it as a single .glb (or a .gltf with embedded data) to open it here`);
          return await open({ kind: 'glb', name: file.name, data: text, bytes: file.size });
        }
        throw new Error(`${file.name} is neither a Rig Forge doc (no "ops" list) nor a glTF model`);
      }
      throw new Error(`can't open ${file.name}: drop a .rig.json, .glb or .gltf file`);
    } catch (e) { toast(e.message, { error: true }); }
  };
  $('openfile').onclick = () => pick.click();
  pick.onchange = () => { take(pick.files[0]); pick.value = ''; };
  let depth = 0;
  const files = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
  // (the Paint template picture takes its own drops: a painted image)
  const ours = (e) => !e.target.closest?.('#uf-open');
  addEventListener('dragenter', (e) => { if (!files(e) || !ours(e)) return; depth++; drop.hidden = false; });
  addEventListener('dragleave', () => { if (--depth <= 0) { depth = 0; drop.hidden = true; } });
  addEventListener('dragover', (e) => { if (files(e) && ours(e)) e.preventDefault(); else if (files(e)) drop.hidden = true; });
  addEventListener('drop', (e) => {
    depth = 0; drop.hidden = true;
    if (!files(e) || !ours(e) || e.defaultPrevented) return;
    e.preventDefault();
    take(e.dataTransfer.files[0]);
  });
}
