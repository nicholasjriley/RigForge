// Paint template panel (core/template.js) for the doc on show. Make it here (layout views | paper | cube, size,
// paper triangles), see its images (the labelled template, the model's current colours on the same layout, the plain
// label map, the legend) and download them. Server: POST /api/doc/<doc>/template makes it into <models>/templates/,
// GET .../template says what is there, GET .../templatefile?kind=&dl=1 hands out a file. Import: a painted copy
// (button or dropped on the picture) goes to POST .../paint as the body and becomes the base colour (import_paint).
// Move: the imported paint nudged / scaled / turned by hand (POST .../paint?adjust=1): the Check picture redraws as the
// numbers change (preview), the model takes it about a second after the last change.
const KINDS = [
  ['template', 'Template', 'Each part in its own colour, outlined and named: hand this to an image model (or a person) to paint'],
  ['coloring', 'Coloring book', 'Black outlines on white with each part named inside its region, nothing filled in: print it and colour it, or hand it to an image model; import the coloured page the same way'],
  ['print', 'Print page', 'The coloring book page laid out for printing (8.5 x 11 or A4, 300 dpi): every picture as big as fits, the gap between them set beside it; colour it in and import the scan or photo of the whole page'],
  ['look', 'Colours', "The model's current colours on the same layout"],
  ['labels', 'Labels', 'The part colours alone, no lines or names: a segmentation map'],
  ['legend', 'Legend', 'Which colour is which part'],
  ['check', 'Check', 'The painting as taken out of the imported image, the template\'s outlines over it in magenta: where the colours sit off the outlines, move the paint below'],
];

export function initUnfold(ctx) {
  const $ = (id) => document.getElementById(id);
  const box = $('unfold'), img = $('uf-img'), msg = (t, cls = '') => { $('uf-msg').textContent = t; $('uf-msg').className = cls; };
  let kind = 'template', info = null, doc = null, busy = false, held = 0; // held: an import's message stays through the reload it causes

  const tabs = $('uf-tabs');
  for (const [k, label, title] of KINDS) {
    const b = document.createElement('button'); b.textContent = label; b.title = title; b.dataset.kind = k;
    b.onclick = () => { kind = k; show(); };
    tabs.append(b);
  }
  $('uf-layout').onchange = () => { $('uf-trisrow').hidden = $('uf-layout').value !== 'paper'; };
  $('uf-make').onclick = make;
  $('uf-import').onclick = () => $('uf-file').click();
  $('uf-file').onchange = () => { const f = $('uf-file').files[0]; $('uf-file').value = ''; if (f) importPaint(f); };
  $('uf-unpaint').onclick = unpaint;
  for (const id of ['uf-cbnames', 'uf-cbwidth', 'uf-cbopacity', 'uf-cbpaper', 'uf-cbgap', 'uf-cbrotate']) $(id).onchange = recolor;
  // drop a painted image on the picture
  const drop = $('uf-open');
  drop.addEventListener('dragover', (e) => { if ([...e.dataTransfer.types].includes('Files')) { e.preventDefault(); drop.classList.add('drop'); } });
  drop.addEventListener('dragleave', () => drop.classList.remove('drop'));
  drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('drop'); const f = [...e.dataTransfer.files].find((x) => x.type.startsWith('image/')); if (f) importPaint(f); else msg('Drop an image file (png, jpg, webp).', 'error'); });
  box.addEventListener('toggle', () => { if (box.open) refresh(); });

  const fileUrl = (k, dl = false) => `/api/doc/${encodeURIComponent(doc)}/templatefile?kind=${k}&t=${(k === 'check' ? info?.paint?.checkStamp : info?.stamp) || 0}${dl ? '&dl=1' : ''}`;
  function show() {
    if (kind === 'print' && !info?.kinds?.includes('print')) kind = 'coloring'; // (paper: none)
    if (kind === 'check' && !info?.kinds?.includes('check')) kind = 'template';
    for (const b of tabs.children) { b.classList.toggle('on', b.dataset.kind === kind); b.hidden = (b.dataset.kind === 'print' || b.dataset.kind === 'check') && !info?.kinds?.includes(b.dataset.kind); }
    const has = !!info?.exists;
    $('uf-view').hidden = !has;
    $('uf-paintrow').hidden = !info?.paint;
    if (info?.paint) $('uf-paint').textContent = `Painted with ${info.paint.texture}${info.paint.mix < 1 ? ` at ${Math.round(info.paint.mix * 100)}%` : ''}${info.paint.fit ? `; the printed page was found in the image (${info.paint.fit.moved}% off its edges)` : ''}.`;
    $('uf-adj').hidden = !info?.paint?.adjustable;
    if (info?.paint?.adjustable && !adjDirty) writeAdjust(info.paint.adjust || {});
    if (!has) return;
    $('uf-cbrow').hidden = kind !== 'coloring' && kind !== 'print';
    const c = info.coloring;
    if (c && !again) { // (not while another change waits to be drawn: it would undo it)
      $('uf-cbnames').checked = c.names !== false;
      const w = c.lineWidth == null ? 'auto' : String(c.lineWidth), ws = $('uf-cbwidth');
      if (![...ws.options].some((o) => o.value === w)) ws.append(new Option(w + ' px', w));
      ws.value = w;
      const op = String(c.opacity ?? 1), os = $('uf-cbopacity');
      if (![...os.options].some((o) => o.value === op)) os.append(new Option(Math.round(op * 100) + '%', op));
      os.value = op;
      $('uf-cbpaper').value = c.paper || 'letter';
      const g = String(c.gap ?? 0.25), gs = $('uf-cbgap');
      if (![...gs.options].some((o) => o.value === g)) gs.append(new Option(g + ' in', g));
      gs.value = g; $('uf-cbrotate').checked = c.rotate !== false;
    }
    img.src = kind === 'check' && adjDirty && checkUrl ? checkUrl : fileUrl(kind);
    img.alt = `${doc} ${kind}`;
    $('uf-open').href = fileUrl(kind);
    const dl = $('uf-dl'); dl.innerHTML = '<label>Download</label>';
    const pp = info.coloring?.paper || 'letter', pl = pp === 'a4' ? 'A4' : '8.5×11';
    for (const [k, label] of [...KINDS.map(([k, l]) => [k, k === 'print' ? `Print ${pl} PNG` : l]), ['printpdf', `Print ${pl} PDF`], ['json', 'JSON']]) {
      if (!info.kinds.includes(k)) continue;
      const a = document.createElement('a'); a.href = fileUrl(k, true); a.textContent = label; a.download = '';
      a.title = k === 'check' ? `Download ${info.paint?.texture}.check.png` : `Download ${doc}.template${k === 'template' || k === 'json' ? '' : k === 'print' || k === 'printpdf' ? `_coloring_${pp}` : '_' + k}.${k === 'json' ? 'json' : k === 'printpdf' ? 'pdf' : 'png'}`;
      dl.append(a);
    }
  }
  function describe() {
    if (!info?.exists) return msg(`No template for ${doc} yet.`, 'info');
    const when = info.made ? new Date(info.made).toLocaleString() : '';
    const what = `${info.layout} layout${info.tris ? ` (${info.tris} tris)` : ''}, ${info.size} px, ${info.pieces} ${info.layout === 'views' ? 'pictures' : 'pieces'}, ${info.legend.length} labels${when ? ` · ${when}` : ''}`;
    if (info.stale) msg(`${what}. The model has changed since: make it again before painting.`, 'warn');
    else msg(what, 'info');
  }
  async function refresh(keepMsg = false) {
    if (doc !== ctx.doc()) { adjDirty = false; clearTimeout(apTimer); clearTimeout(pvTimer); } // (another doc: its own paint)
    doc = ctx.doc();
    if (!doc || !box.open) return;
    try {
      const r = await fetch(`/api/doc/${encodeURIComponent(doc)}/template`), j = await r.json();
      if (doc !== ctx.doc()) return; // another doc was picked meanwhile
      if (!r.ok) throw new Error(j.error);
      info = j;
      if (info.exists) { $('uf-layout').value = info.layout; $('uf-size').value = String(info.size); if (info.tris) $('uf-tris').value = String(info.tris); $('uf-trisrow').hidden = info.layout !== 'paper'; }
      if (!keepMsg && Date.now() - held > 20000) describe();
      show();
    } catch (e) { msg(e.message, 'error'); }
  }
  async function make() {
    if (busy) return;
    doc = ctx.doc(); busy = true; $('uf-make').disabled = true;
    msg(`Making ${doc}'s template…`, 'info');
    try {
      const body = { layout: $('uf-layout').value, size: Number($('uf-size').value), tris: Number($('uf-tris').value) };
      const r = await fetch(`/api/doc/${encodeURIComponent(doc)}/template`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error);
      info = j; kind = 'template';
      describe(); show();
      $('uf-msg').textContent += ` · made in ${(j.ms / 1000).toFixed(1)} s`;
    } catch (e) { msg(e.message, 'error'); }
    finally { busy = false; $('uf-make').disabled = false; }
  }
  // a painted copy -> the doc's base colour. A new settings op reloads the model through the change event; the same op
  // again (a repaint under the same name) doesn't change the doc, so the viewer is asked to fetch the GLB again.
  async function importPaint(file) {
    if (busy) return;
    doc = ctx.doc(); busy = true; $('uf-import').disabled = true;
    msg(`Importing ${file.name} onto ${doc}…`, 'info');
    try {
      const q = new URLSearchParams({ mix: $('uf-mix').value, ...($('uf-keeplines').checked ? { keepLines: '1' } : {}), ...($('uf-align').checked ? {} : { align: '0' }) });
      const r = await fetch(`/api/doc/${encodeURIComponent(doc)}/paint?${q}`, { method: 'POST', headers: { 'content-type': file.type || 'application/octet-stream' }, body: file });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error);
      // (a note that lines were painted over is news, not a problem; a template made for another version of the model is)
      const notes = j.notes.map((n) => n.replace(/\.?$/, '.')).join(' ');
      msg(`${file.name} is now ${doc}'s paint (${j.texture}).${notes ? ' ' + notes : ''} The model reloads with it (baking takes a few seconds).`, j.atlasMatches ? 'info' : 'warn');
      held = Date.now(); adjDirty = false; kind = 'check'; // (show what was taken out of it, outlines over it)
      if (!j.applied) await ctx.reload();
      await refresh(true);
    } catch (e) { msg(e.message, 'error'); }
    finally { busy = false; $('uf-import').disabled = false; }
  }
  // the coloring book page again with other names / line width / line opacity (no rebuild: a second or so)
  let again = false; // (a change made while a redraw runs: redrawn once more after it, with the controls as they are then)
  async function recolor() {
    if (busy) { again = true; return; }
    doc = ctx.doc(); busy = true;
    try {
      const body = { names: $('uf-cbnames').checked, lineWidth: $('uf-cbwidth').value, opacity: Number($('uf-cbopacity').value), paper: $('uf-cbpaper').value, gap: Number($('uf-cbgap').value), rotate: $('uf-cbrotate').checked };
      const r = await fetch(`/api/doc/${encodeURIComponent(doc)}/template?coloring=1`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error);
      info = j; if (kind === 'print' && !info.kinds.includes('print')) kind = 'coloring'; else if (kind !== 'print') kind = 'coloring'; show();
      msg(`Coloring page redrawn: ${j.coloring.names ? `${j.names} names` : 'no names'}, ${j.coloring.lineWidth ?? 'auto'} px lines, ${Math.round(j.coloring.opacity * 100)}% dark${j.print ? `; print page ${j.print.name} (${j.print.orientation}, ${j.print.tiles?.length || 1} pictures, ${j.coloring.gap} in apart)` : ''}.`, 'info');
    } catch (e) { msg(e.message, 'error'); }
    finally { busy = false; if (again) { again = false; recolor(); } }
  }
  async function unpaint() {
    doc = ctx.doc();
    try {
      const r = await fetch(`/api/doc/${encodeURIComponent(doc)}/paint?paint=off`, { method: 'POST' }), j = await r.json();
      if (!r.ok) throw new Error(j.error);
      await refresh(true);
      msg(`${doc} is back to its own colours.`, 'info'); held = Date.now();
    } catch (e) { msg(e.message, 'error'); }
  }
  // ---- move the paint by hand ----
  let adjDirty = false, checkUrl = null, pvTimer = 0, apTimer = 0, previewing = false, previewAgain = false, applying = false, applyAgain = false;
  const num = (id, d) => { const v = Number($(id).value); return Number.isFinite(v) ? v : d; };
  const readAdjust = () => ({ x: num('uf-ax', 0), y: num('uf-ay', 0), scaleX: num('uf-asx', 100) / 100, scaleY: num('uf-asy', 100) / 100, rotate: num('uf-arot', 0) });
  function writeAdjust(a) {
    $('uf-ax').value = +(a.x || 0).toFixed(3); $('uf-ay').value = +(a.y || 0).toFixed(3);
    $('uf-asx').value = +((a.scaleX ?? 1) * 100).toFixed(2); $('uf-asy').value = +((a.scaleY ?? 1) * 100).toFixed(2); $('uf-arot').value = +(a.rotate || 0).toFixed(2);
    $('uf-alock').checked = (a.scaleX ?? 1) === (a.scaleY ?? 1);
  }
  const adjText = (a) => [a.x || a.y ? `moved ${a.x}% right, ${a.y}% down` : '', a.scaleX !== 1 || a.scaleY !== 1 ? `scaled ${+(a.scaleX * 100).toFixed(2)}% x ${+(a.scaleY * 100).toFixed(2)}%` : '', a.rotate ? `turned ${a.rotate}°` : ''].filter(Boolean).join(', ') || 'where the import put it';
  function adjChanged(src) {
    if ($('uf-alock').checked && (src === 'uf-asx' || src === 'uf-asy')) $(src === 'uf-asx' ? 'uf-asy' : 'uf-asx').value = $(src).value;
    adjDirty = true;
    if (kind !== 'check') { kind = 'check'; show(); }
    clearTimeout(pvTimer); pvTimer = setTimeout(previewAdj, 120);
    clearTimeout(apTimer); apTimer = setTimeout(applyAdj, 1200);
  }
  const adjPost = (body) => fetch(`/api/doc/${encodeURIComponent(doc)}/paint?adjust=1`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ adjust: readAdjust(), reset: true, ...body }) });
  // the check picture with the numbers as they are (no model change, a fraction of a second)
  async function previewAdj() {
    if (previewing) { previewAgain = true; return; }
    previewing = true; doc = ctx.doc();
    try {
      const r = await adjPost({ preview: true });
      if (!r.ok) throw new Error((await r.json()).error);
      const u = URL.createObjectURL(await r.blob());
      if (checkUrl) URL.revokeObjectURL(checkUrl);
      checkUrl = u; if (kind === 'check') img.src = u;
    } catch (e) { msg(e.message, 'error'); }
    finally { previewing = false; if (previewAgain) { previewAgain = false; previewAdj(); } }
  }
  // the paint on the model with them (re-imports the kept image: a few seconds, then the model reloads)
  async function applyAdj() {
    if (applying) { applyAgain = true; return; }
    applying = true; doc = ctx.doc();
    const a = readAdjust();
    msg(`Putting the paint on the model ${adjText(a)}…`, 'info');
    try {
      const r = await adjPost({}), j = await r.json();
      if (!r.ok) throw new Error(j.error);
      if (!applyAgain) {
        msg(`Paint ${adjText(j.adjust)}. The model reloads with it.`, j.atlasMatches ? 'info' : 'warn'); held = Date.now();
        adjDirty = false; await refresh(true); // (the saved check picture now; the model's rebuild can take a while)
        if (!j.applied) await ctx.reload();
      }
    } catch (e) { msg(e.message, 'error'); }
    finally { applying = false; if (applyAgain) { applyAgain = false; applyAdj(); } }
  }
  for (const id of ['uf-ax', 'uf-ay', 'uf-asx', 'uf-asy', 'uf-arot']) $(id).addEventListener('input', () => adjChanged(id));
  for (const b of $('uf-adj').querySelectorAll('[data-nudge]')) b.onclick = () => {
    const [axis, sign] = b.dataset.nudge.split(','), id = axis === 'x' ? 'uf-ax' : 'uf-ay';
    $(id).value = +(num(id, 0) + Number(sign) * Number($('uf-astep').value)).toFixed(3); adjChanged(id);
  };
  $('uf-areset').onclick = () => { writeAdjust({}); adjChanged('uf-areset'); };
  return { refresh };
}
