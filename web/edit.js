// Edit mode: click the model to select a solid or flesh shape, then move / resize / recolour / delete / mirror it, or
// place a small detail on the surface (Button, Plate, Rod, Text). Every change is an ordinary op sent to
// POST /api/doc/<doc>/edit (applied all-or-nothing with a build + check: a change that breaks the build is refused),
// so it lands in the op log, Undo takes it back, and the version switcher's LOD levels rebuild from it.
import * as THREE from 'three';
import { textPolygons, textQuat, facingVec, checkText } from '/font.js';

const r4 = (v) => Math.round(v * 1e4) / 1e4;
const v3 = (v) => [r4(v.x), r4(v.y), r4(v.z)];
const UP = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);
// the tools and what their three number fields mean (null = not used)
const TOOLS = {
  select: { fields: [null, null, null] },
  button: { fields: ['Diameter', 'Height', null], hint: 'click the surface where the button goes' },
  plate: { fields: ['Width', 'Height', 'Thickness'], hint: 'click the surface where the plate goes (it lies flat on it)' },
  rod: { fields: ['Diameter', null, null], hint: 'click one end of the rod, then the other' },
  text: { fields: ['Height', 'Depth', null], hint: 'type the letters, then click the surface where they go (engrave cuts them into the solid you click)' },
};

export function initEdit(ctx) {
  const $ = (id) => document.getElementById(id);
  const S = { on: false, tool: 'select', sel: null, place: null, rodA: null, ghosts: [], helper: null, busy: false, unit: 1 };
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  const msg = (t, cls = '') => { const m = $('ed-msg'); m.textContent = t; m.className = cls; };
  const num = (id) => Number($(id).value);

  // ---- on / off, tools, fields
  $('editbtn').onclick = () => setOn(!S.on);
  function setOn(v) {
    S.on = v; $('edit').hidden = !v; $('editbtn').classList.toggle('on', v);
    if (v) {
      ctx.bindPose(); // ops are written in the bind pose: edit there
      S.unit = Math.max(0.01, ctx.frame.size);
      const nice = (x) => +x.toPrecision(2), u = S.unit;
      // each tool keeps its own field values while you switch between them
      S.vals = { button: [u * 0.02, u * 0.01, 0], plate: [u * 0.02, u * 0.01, u * 0.004], rod: [u * 0.02, 0, 0], text: [u * 0.03, u * 0.006, 0] };
      for (const v of Object.values(S.vals)) v.forEach((x, i) => (v[i] = nice(x)));
      $('ed-step').value = nice(u * 0.005);
      S.tool = 'select'; setTool('select');
      msg('click the model to select a part');
    } else { cancel(); select(null); }
    ctx.render();
  }
  document.querySelectorAll('[data-tool]').forEach((b) => (b.onclick = () => setTool(b.dataset.tool)));
  function setTool(t) {
    if (S.vals?.[S.tool]) S.vals[S.tool] = ['ed-a', 'ed-b', 'ed-c'].map(num);
    S.tool = t; cancel();
    if (S.vals?.[t]) S.vals[t].forEach((v, i) => ($(`ed-${'abc'[i]}`).value = v));
    document.querySelectorAll('[data-tool]').forEach((b) => b.classList.toggle('on', b.dataset.tool === t));
    TOOLS[t].fields.forEach((f, i) => { const k = 'abc'[i]; $(`ed-l${k}`).textContent = f || ''; $(`ed-${k}`).hidden = !f; $(`ed-l${k}`).hidden = !f; });
    $('ed-placeopts').hidden = t === 'select'; $('ed-textopts').hidden = t !== 'text';
    if (TOOLS[t].hint) msg(TOOLS[t].hint);
  }
  for (const id of ['ed-a', 'ed-b', 'ed-c', 'ed-color', 'ed-mirror', 'ed-text', 'ed-engrave']) $(id).addEventListener('input', () => { if (S.place) showGhost(); });

  // ---- clicks on the model (a press and release without dragging: drags still orbit)
  let down = null;
  ctx.canvas.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY, t: performance.now() }; });
  ctx.canvas.addEventListener('pointerup', (e) => {
    if (!S.on || !down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5 || performance.now() - down.t > 600) return;
    if (ctx.opt.views !== 1) { msg('edit in the 1 view layout', 'warn'); return; }
    const r = ctx.canvas.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    const hit = hitAt(ndc);
    if (hit) clickAt(hit.point, hit.normal, hit.part);
  });
  function hitAt(p) {
    if (!ctx.model) return null;
    ray.setFromCamera(p, ctx.cam);
    const meshes = []; ctx.model.traverseVisible((o) => { if (o.isMesh && !o.userData.gizmo && !o.userData.wire && !o.userData.look) meshes.push(o); });
    const h = ray.intersectObjects(meshes, false)[0];
    if (!h) return null;
    const n = h.face.normal.clone().transformDirection(h.object.matrixWorld);
    if (n.dot(ray.ray.direction) > 0) n.negate();
    return { point: h.point.clone(), normal: n.normalize(), part: h.object.geometry.userData?.part || null };
  }
  async function clickAt(P, N, part) {
    if (S.tool === 'select') { select(await pick({ point: v3(P), part })); return; }
    if (S.tool === 'text') { try { checkText($('ed-text').value); } catch (e) { msg(e.message, 'error'); return; } }
    const under = await pick({ point: v3(P), part }); // the detail rides the bone of what it sits on
    const bone = under?.bone || null;
    if (S.tool === 'text') {
      S.place = { tool: 'text', P, N, bone, under };
      showGhost();
      const cut = $('ed-engrave').checked;
      msg(cut && under?.kind !== 'solid' ? `${under?.name || 'that'} is flesh, not a solid: engrave works on solids, so this text will be raised`
        : `text ${cut ? 'cut into' : 'on'} ${under?.name || 'the surface'}${bone ? ` (bone ${bone})` : ''}: Add or Enter to keep it, Esc to drop it`, cut && under?.kind !== 'solid' ? 'warn' : '');
      $('ed-add').disabled = false;
      return;
    }
    if (S.tool === 'rod') {
      if (!S.rodA) { S.rodA = { P, N, bone }; msg('now click the other end'); showMarker(P); return; }
      S.place = { tool: 'rod', A: S.rodA.P, B: P, N, bone: S.rodA.bone || bone }; S.rodA = null;
    } else S.place = { tool: S.tool, P, N, bone };
    showGhost();
    msg(`${S.tool} on ${under?.name || 'the surface'}${bone ? ` (bone ${bone})` : ''}: Add or Enter to keep it, Esc to drop it`);
    $('ed-add').disabled = false;
  }

  // ---- server
  const api = async (action, body) => {
    const r = await fetch(`/api/doc/${ctx.opt.doc}/${action}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json();
    if (!r.ok || j.error) throw new Error(j.error || r.statusText);
    return j;
  };
  const pick = (body) => api('pick', body).catch((e) => { msg(e.message, 'error'); return null; });
  async function apply(ops, after) {
    if (S.busy) return;
    S.busy = true; msg('applying…');
    try {
      const r = await api('edit', { ops });
      await ctx.reload();
      msg(`${after || 'done'} · check score ${r.score}${r.problems.length ? ` · ${r.problems[0]}` : ''}`, r.problems.length ? 'warn' : '');
      return r;
    } catch (e) { msg(e.message, 'error'); return null; } finally { S.busy = false; }
  }

  // ---- selection
  function select(info) {
    S.sel = info && info.kind !== 'none' ? info : null;
    if (S.helper) { ctx.scene.remove(S.helper); S.helper = null; }
    const box = $('ed-sel');
    if (!S.sel) { box.hidden = true; ctx.render(); return; }
    box.hidden = false;
    const s = S.sel, solid = s.kind === 'solid';
    if (s.bbox) {
      S.helper = new THREE.Box3Helper(new THREE.Box3(new THREE.Vector3(...s.bbox[0]), new THREE.Vector3(...s.bbox[1])).expandByScalar(S.unit * 0.002), 0xe0a84a);
      S.helper.material.depthTest = false; S.helper.renderOrder = 20; S.helper.userData.gizmo = true; ctx.scene.add(S.helper);
    }
    const dims = s.bbox ? s.bbox[1].map((v, k) => +(v - s.bbox[0][k]).toPrecision(3)).join(' × ') + ' m' : '';
    $('ed-name').textContent = `${s.name}`;
    $('ed-what').textContent = [solid ? `solid${s.prim ? ` · ${s.prim.kind}` : ' · boolean result'}` : s.kind === 'shape' ? `flesh shape · ${s.shapeKind}` : 'part', s.bone && `bone ${s.bone}`, dims].filter(Boolean).join(' · ');
    $('ed-move').hidden = !solid; $('ed-scale').hidden = !(solid && s.editable && ['box', 'sphere', 'cylinder', 'cone', 'text'].includes(s.prim?.kind));
    $('ed-retext').hidden = !(solid && s.prim?.kind === 'text');
    if (s.prim?.kind === 'text') $('ed-seltext').value = s.prim.text;
    $('ed-mirrorcopy').hidden = !(solid && s.editable && plainCoords(s.prim));
    $('ed-recolor').hidden = s.kind === 'part'; $('ed-del').hidden = s.kind === 'part';
    if (/^#[0-9a-f]{6}$/i.test(s.color || '')) $('ed-selcolor').value = s.color;
    ctx.render();
  }
  async function reselect() { if (S.sel?.kind === 'solid') select(await pick({ name: S.sel.name })); }
  const opFor = (s) => (s.kind === 'solid' ? { op: 'edit_solid', name: s.name } : { op: 'edit_shape', id: s.name });
  document.querySelectorAll('[data-move]').forEach((b) => (b.onclick = () => nudge(b.dataset.move)));
  function nudge(axis) {
    const s = S.sel; if (!s || s.kind !== 'solid') return;
    const st = num('ed-step'), d = [0, 0, 0]; d['xyz'.indexOf(axis[1])] = axis[0] === '-' ? -st : st;
    apply([{ op: 'edit_solid', name: s.name, translate: d }], `moved ${s.name}`).then((r) => r && reselect());
  }
  document.querySelectorAll('[data-scale]').forEach((b) => (b.onclick = () => scale(Number(b.dataset.scale))));
  function scale(f) {
    const s = S.sel, p = s?.prim; if (!p) return;
    const set = p.kind === 'box' ? { size: p.size.map((v) => r4(v * f)) } : p.kind === 'text' ? { height: r4(p.height * f), depth: r4(p.depth * f) }
      : { radius: r4(p.radius * f), ...(p.tipRadius ? { tipRadius: r4(p.tipRadius * f) } : {}) };
    apply([{ op: 'edit_solid', name: s.name, set }], `${s.name} ${f > 1 ? 'larger' : 'smaller'}`).then((r) => r && reselect());
  }
  $('ed-selcolor').addEventListener('change', (e) => { const s = S.sel; if (s) apply([{ ...opFor(s), set: { color: e.target.value } }], `recoloured ${s.name}`).then((r) => r && reselect()); });
  $('ed-seltext').addEventListener('keydown', (e) => {
    const s = S.sel; if (e.key !== 'Enter' || s?.prim?.kind !== 'text') return;
    const t = e.target.value;
    try { checkText(t); } catch (err) { msg(err.message, 'error'); return; }
    if (t !== s.prim.text) apply([{ op: 'edit_solid', name: s.name, set: { text: t } }], `${s.name} now reads '${t}'`).then((r) => r && reselect());
  });
  $('ed-del').onclick = () => { const s = S.sel; if (!s) return; apply([s.kind === 'solid' ? { op: 'remove_solid', name: s.name } : { op: 'remove_shape', id: s.name }], `deleted ${s.name}`).then((r) => r && select(null)); };
  // a mirrored copy (x -> -x) of a single-primitive solid with plain coordinates; bone .L <-> .R when that bone exists
  const plainCoords = (p) => p && ['center', 'from', 'to'].every((k) => p[k] == null || Array.isArray(p[k])) && !p.points;
  const sideSwap = (n) => (n || '').replace(/\.L$/, '.~').replace(/\.R$/, '.L').replace(/\.~$/, '.R');
  $('ed-mirrorcopy').onclick = () => {
    const s = S.sel, p = s?.prim; if (!p) return;
    if (s.bbox && Math.abs(s.bbox[0][0] + s.bbox[1][0]) < S.unit * 0.002) { msg(`${s.name} sits on the centre line: a mirror copy would land on itself`, 'warn'); return; }
    const flip = (q) => (q ? [-q[0], q[1], q[2]] : q);
    const names = ctx.solidNames();
    let name = sideSwap(s.name) !== s.name ? sideSwap(s.name) : `${s.name}_mirror`;
    for (let i = 2; names.has(name); i++) name = `${s.name}_mirror${i}`;
    const bone = s.bone && ctx.summary.bones.some((b) => b.name === sideSwap(s.bone)) ? sideSwap(s.bone) : s.bone;
    if (p.kind === 'text') { // laid out afresh facing the other way, so it still reads left to right
      const { kind, rotation, facing, ...rest } = p, f = facingVec(facing || 'z');
      const op = { op: 'add_text', name, ...rest, center: flip(p.center), ...(rotation ? { rotation: [rotation[0], -rotation[1], -rotation[2]] } : { facing: [-f[0], f[1], f[2]] }), color: s.color || undefined, ...(s.material ? { material: s.material } : {}), ...(bone ? { bone } : {}) };
      for (const k of Object.keys(op)) if (op[k] == null) delete op[k];
      return apply([op], `mirrored ${s.name} as ${name}`);
    }
    const op = { op: 'add_solid', name, ...p, center: flip(p.center), from: flip(p.from), to: flip(p.to), ...(p.rotation ? { rotation: [p.rotation[0], -p.rotation[1], -p.rotation[2]] } : {}), color: s.color || undefined, ...(s.material ? { material: s.material } : {}), ...(bone ? { bone } : {}) };
    for (const k of Object.keys(op)) if (op[k] == null) delete op[k];
    apply([op], `mirrored ${s.name} as ${name}`);
  };

  // ---- placing a detail
  const uniq = (base) => { const names = ctx.solidNames(); let i = 1; while (names.has(`${base}_${i}`) || names.has(`${base}_${i}.L`) || names.has(`${base}_${i}.R`)) i++; return `${base}_${i}`; };
  function placementOps() {
    const pl = S.place, a = num('ed-a'), b = num('ed-b'), c = num('ed-c'), color = $('ed-color').value;
    const at = pl.tool === 'rod' ? pl.A.clone().lerp(pl.B, 0.5) : pl.P;
    const both = $('ed-mirror').checked && Math.abs(at.x) > S.unit * 0.002;
    const name = uniq(pl.tool) + (both ? (at.x >= 0 ? '.L' : '.R') : '');
    const base = { op: 'add_solid', name, color, ...(pl.bone ? { bone: pl.bone } : {}), ...(both ? { mirror: true } : {}) };
    if (pl.tool === 'text') { // raised: the slab sits 30% of its depth into the surface; engraved: centred on it, cutting depth/2
      const cut = $('ed-engrave').checked && pl.under?.kind === 'solid' ? pl.under.name : null;
      const facing = snapAxis(pl.N), op = { op: 'add_text', text: $('ed-text').value, height: r4(a), depth: r4(b), facing };
      if (cut) return [{ ...op, cut, center: v3(pl.P), ...(both ? { mirror: true } : {}) }];
      return [{ ...op, name: uniq('text') + (both ? (at.x >= 0 ? '.L' : '.R') : ''), center: v3(pl.P.clone().addScaledVector(pl.N, b * 0.2)), color, ...(pl.bone ? { bone: pl.bone } : {}), ...(both ? { mirror: true } : {}) }];
    }
    if (pl.tool === 'button') { // a short cylinder standing on the surface, a little sunk in so it never floats
      return [{ ...base, kind: 'cylinder', from: v3(pl.P.clone().addScaledVector(pl.N, -b * 0.3)), to: v3(pl.P.clone().addScaledVector(pl.N, b)), radius: r4(a / 2), segments: 16 }];
    }
    if (pl.tool === 'plate') { // a thin box lying on the surface: local z along the normal, local x level
      const q = plateQuat(pl.N), e = new THREE.Euler().setFromQuaternion(q, 'XYZ');
      return [{ ...base, kind: 'box', center: v3(pl.P.clone().addScaledVector(pl.N, c * 0.5 - c * 0.3)), size: [r4(a), r4(b), r4(c)], rotation: [e.x, e.y, e.z].map((x) => r4(THREE.MathUtils.radToDeg(x))) }];
    }
    return [{ ...base, kind: 'cylinder', from: v3(pl.A), to: v3(pl.B), radius: r4(a / 2), segments: 12 }];
  }
  function plateQuat(n) {
    const x = new THREE.Vector3().crossVectors(UP, n); if (x.lengthSq() < 1e-6) x.set(1, 0, 0); x.normalize();
    const y = new THREE.Vector3().crossVectors(n, x).normalize();
    return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, n));
  }
  // a normal within ~2.5 degrees of an axis becomes that axis ("z", "-x"...): cleaner ops, letters square to the face
  function snapAxis(n) {
    for (const [k, v] of Object.entries({ x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1], '-x': [-1, 0, 0], '-y': [0, -1, 0], '-z': [0, 0, -1] })) if (n.x * v[0] + n.y * v[1] + n.z * v[2] > 0.999) return k;
    return v3(n);
  }
  // the lettering, flat, on its front face: the same outline and rotation the build uses
  function textGhost(op, mat) {
    const { polys } = textPolygons(op.text, { height: op.height });
    const shapes = polys.map((pl) => new THREE.Shape(pl.map(([x, y]) => new THREE.Vector2(x, y))));
    const g = new THREE.Mesh(new THREE.ShapeGeometry(shapes), mat);
    const f = facingVec(op.facing || 'z'), q = textQuat(f);
    g.quaternion.set(...q);
    g.position.set(...op.center).addScaledVector(new THREE.Vector3(...f).normalize(), op.depth * (op.cut ? 0 : 0.5));
    return g;
  }
  function ghostOf(op, mat) {
    let g;
    if (op.op === 'add_text') g = textGhost(op, mat);
    else if (op.kind === 'box') {
      g = new THREE.Mesh(new THREE.BoxGeometry(...op.size), mat);
      g.position.set(...op.center); g.quaternion.setFromEuler(new THREE.Euler(...op.rotation.map(THREE.MathUtils.degToRad), 'XYZ'));
    } else {
      const A = new THREE.Vector3(...op.from), B = new THREE.Vector3(...op.to), L = A.distanceTo(B);
      g = new THREE.Mesh(new THREE.CylinderGeometry(op.radius, op.radius, L, op.segments), mat);
      g.position.copy(A).lerp(B, 0.5); g.quaternion.setFromUnitVectors(UP, B.clone().sub(A).normalize());
    }
    g.renderOrder = 15; g.userData.gizmo = true;
    return g;
  }
  function showGhost() {
    clearGhosts();
    const mat = new THREE.MeshBasicMaterial({ color: $('ed-color').value, transparent: true, opacity: 0.6, depthTest: false, side: THREE.DoubleSide });
    let ops;
    try { ops = placementOps(); } catch (e) { msg(e.message, 'error'); ctx.render(); return; }
    for (const op of ops) {
      const g = ghostOf(op, mat); S.ghosts.push(g); ctx.scene.add(g);
      // mirrored text is laid out afresh on the other side (so it still reads left to right), like the build does
      if (op.mirror && op.op === 'add_text') { const f = facingVec(op.facing); const m = ghostOf({ ...op, center: [-op.center[0], op.center[1], op.center[2]], facing: [-f[0], f[1], f[2]] }, mat); S.ghosts.push(m); ctx.scene.add(m); }
      else if (op.mirror) { const m = g.clone(); m.position.x *= -1; m.quaternion.set(g.quaternion.x, -g.quaternion.y, -g.quaternion.z, g.quaternion.w); S.ghosts.push(m); ctx.scene.add(m); }
    }
    ctx.render();
  }
  function showMarker(P) {
    clearGhosts();
    const m = new THREE.Mesh(new THREE.SphereGeometry(S.unit * 0.006, 12, 8), new THREE.MeshBasicMaterial({ color: '#e0a84a', depthTest: false }));
    m.position.copy(P); m.renderOrder = 15; m.userData.gizmo = true; S.ghosts.push(m); ctx.scene.add(m); ctx.render();
  }
  const clearGhosts = () => { for (const g of S.ghosts) ctx.scene.remove(g); S.ghosts = []; };
  function cancel() { S.place = null; S.rodA = null; clearGhosts(); $('ed-add').disabled = true; ctx.render(); }
  $('ed-add').onclick = confirm;
  async function confirm() {
    if (!S.place) return;
    const ops = placementOps();
    const o = ops[0], label = o.cut ? `cut '${o.text}' into ${o.cut}` : `added ${o.name}`;
    const r = await apply(ops, `${label}${o.mirror ? ' on both sides' : ''}`);
    if (r) { cancel(); select(await pick({ name: o.cut || o.name })); }
  }
  $('ed-undo').onclick = async () => {
    try { await api('undo', { n: 1 }); await ctx.reload(); msg('undid the last op'); await reselect(); } catch (e) { msg(e.message, 'error'); }
  };

  // ---- keys: Enter keeps a placement, Esc drops it (or the selection), arrows move the selection (shift: up/down)
  addEventListener('keydown', (e) => {
    if (!S.on || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
    if (e.key === 'Enter' && S.place) { e.preventDefault(); confirm(); }
    else if (e.key === 'Escape') { if (S.place || S.rodA) cancel(); else select(null); }
    else if ((e.key === 'Delete' || e.key === 'Backspace') && S.sel) $('ed-del').click();
    else if (S.sel?.kind === 'solid' && e.key.startsWith('Arrow')) {
      e.preventDefault();
      const k = { ArrowLeft: '-x', ArrowRight: '+x', ArrowUp: e.shiftKey ? '+y' : '-z', ArrowDown: e.shiftKey ? '-y' : '+z' }[e.key];
      nudge(k);
    }
  });

  // for checks (the browser pane may be hidden: drive it without the mouse)
  window.__rfEdit = {
    state: S, setOn, setTool, select: async (point, part) => select(await pick({ point, part })), confirm, cancel,
    clickAt: (P, N, part) => clickAt(new THREE.Vector3(...P), new THREE.Vector3(...N).normalize(), part),
    clickScreen: (x, y) => { const h = hitAt(new THREE.Vector2(x, y)); if (h) return clickAt(h.point, h.normal, h.part).then(() => v3(h.point)); return null; },
    placementOps: () => (S.place ? placementOps() : null),
    ndcOf: (P) => { const v = new THREE.Vector3(...P).project(ctx.cam); return [v.x, v.y]; },
  };
  return { loaded: () => { if (S.on && S.sel?.kind === 'solid') reselect(); } };
}
