// Watch a build (Dec 2026): while the server builds a doc, draw what it is doing instead of a blank wait.
// The server streams /api/doc/<name>/watch (core/watch.js); this plays it in the 3D view: bones grow in op order, a
// coarse ghost of every SDF shape is added, a scan plane sweeps the flesh group being meshed, each group's real
// surface replaces its ghosts, solids drop in, the skin flashes its bone colours, and the GLB replaces it all. A
// ticker shows the stages, the server's real progress and the op being drawn. Presentation only.
//
// Setting: Builds = "watch when slow" (default: only when a build is not cached and takes over half a second),
// "always", "off"; kept in localStorage 'rf.watchBuilds', or ?watch=auto|always|off. Skip (or Esc) ends one.
import * as THREE from 'three';

const KEY = 'rf.watchBuilds', SLOW_MS = 500;
const toLin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const LIN8 = Float32Array.from({ length: 256 }, (_, i) => toLin(i / 255));
const unb64 = (s, T) => { const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return new T(u.buffer); };
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const fmtK = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e4 ? `${Math.round(n / 1e3)}k` : String(n));

function geometry(m, colors = true) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(unb64(m.p, Float32Array), 3));
  g.setIndex(new THREE.BufferAttribute(unb64(m.i, m.w === 4 ? Uint32Array : Uint16Array), 1));
  if (colors && m.c) { const c8 = unb64(m.c, Uint8Array), c = new Float32Array(c8.length); for (let i = 0; i < c.length; i++) c[i] = LIN8[c8[i]]; g.setAttribute('color', new THREE.BufferAttribute(c, 3)); }
  g.computeVertexNormals(); g.computeBoundingBox();
  return g;
}
const rgbColor = (rgb) => new THREE.Color().setRGB(...rgb, THREE.SRGBColorSpace);

const CSS = `
#bw { position: fixed; left: 50%; bottom: 60px; transform: translateX(-50%); width: min(600px, calc(100% - 40px)); background: #15171bee; color: #e8e6e1;
  border: 1px solid #3a3f4a; border-radius: 10px; padding: 8px 12px 9px; font: 12px/1.35 system-ui, sans-serif; box-sizing: border-box; z-index: 5; }
#bw .top { display: flex; align-items: center; gap: 8px; } #bw .top b { color: #e0a84a; letter-spacing: .06em; font-size: 11px; }
#bw .top .doc { font-weight: 600; } #bw .top .grow { flex: 1; } #bw .top .time { color: #9aa0aa; font-variant-numeric: tabular-nums; }
#bw button { background: #1a1d22; color: #e8e6e1; border: 1px solid #3a3f4a; border-radius: 5px; padding: 1px 8px; font: inherit; cursor: pointer; }
#bw .stages { display: flex; gap: 4px; flex-wrap: wrap; margin: 6px 0 4px; }
#bw .stages span { padding: 0 7px; border-radius: 9px; border: 1px solid #3a3f4a; color: #6c727c; font-size: 11px; }
#bw .stages span.on { border-color: #e0a84a; color: #e0a84a; } #bw .stages span.done { color: #9aa0aa; border-color: #4a505a; }
#bw .now { color: #c9c6c0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
#bw .bar { height: 3px; background: #2a2e36; border-radius: 2px; margin: 4px 0 5px; overflow: hidden; } #bw .bar i { display: block; height: 100%; width: 0; background: #e0a84a; transition: width .15s linear; }
#bw ol { list-style: none; margin: 0; padding: 0; font: 11px/1.45 ui-monospace, monospace; color: #6c727c; }
#bw ol li { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; } #bw ol li.cur { color: #e8e6e1; } #bw ol li.cur::before { content: '\\25B6  '; color: #e0a84a; }
#bw ol li.seen { color: #9aa0aa; }
@media (max-width: 640px) { #bw { bottom: 52%; } }
`;

export function watchMode() {
  const q = new URLSearchParams(location.search);
  if (q.get('hud') === '0') return 'off'; // headless renders draw the finished model only
  const v = q.get('watch') || (() => { try { return localStorage.getItem(KEY); } catch { return null; } })();
  return ['auto', 'always', 'off'].includes(v) ? v : 'auto';
}
export function setWatchMode(v) { try { localStorage.setItem(KEY, v); } catch {} }

// api: { scene, boneColor(i) (raw sRGB THREE.Color), frame(box3) (fit the cameras: a fresh load only), showModel(bool) }
export function initWatch(api) {
  const root = new THREE.Group(); root.name = 'build-watch'; root.visible = false; api.scene.add(root);
  let run = null; // the build being watched
  if (!document.getElementById('bw-css')) { const st = document.createElement('style'); st.id = 'bw-css'; st.textContent = CSS; document.head.append(st); }
  const box = document.createElement('div'); box.id = 'bw'; box.hidden = true; box.setAttribute('role', 'status');
  box.innerHTML = `<div class="top"><b>BUILDING</b><span class="doc"></span><span class="grow"></span><span class="time"></span><button type="button" title="Stop drawing this build (Esc); the model still loads">Skip</button></div>
    <div class="stages"></div><div class="now"></div><div class="bar"><i></i></div><ol></ol>`;
  document.body.append(box);
  const $ = (s) => box.querySelector(s);
  $('button').onclick = () => run?.skip();
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && run?.shown) run.skip(); });

  function clear() { for (const o of [...root.children]) { root.remove(o); o.traverse((x) => { x.geometry?.dispose(); x.material?.dispose?.(); }); } }

  // ---- one watched build
  function start(name, hash, query, { fresh = false, force = false } = {}) {
    run?.cancel();
    const mode = force ? 'always' : watchMode();
    if (mode === 'off') return Promise.resolve();
    const ctl = new AbortController();
    const R = run = { shown: false, ended: false, skipped: false, t0: performance.now(), queue: [], wait: 0, last: performance.now(), ops: [], cur: -1, seen: new Set(),
      bones: [], ghosts: new Map(), groupOps: new Map(), groupBox: new Map(), real: new Map(), scan: null, frameBox: new THREE.Box3(), stage: 'bones', counts: {}, srvDone: null };
    let resolve; const done = new Promise((r) => (resolve = r));
    const finish = () => { if (R.resolved) return; R.resolved = true; clearInterval(R.timer); resolve(); };
    R.cancel = () => { ctl.abort(); R.ended = true; finish(); hide(); };
    R.skip = () => { R.skipped = true; ctl.abort(); hide(); finish(); };
    const show = () => {
      if (R.shown || R.skipped || R.resolved) return;
      R.shown = true; clear(); root.visible = true; box.hidden = false;
      if (R.ops.length) api.showModel(false); // (only once there is a build to draw: a new export of a built doc keeps the model)
      $('.doc').textContent = name; drawOps(); drawStages();
      if (fresh && !R.frameBox.isEmpty()) api.frame(R.frameBox.clone());
    };
    function hide() { box.hidden = true; root.visible = false; clear(); if (R.shown) api.showModel(true); }
    R.hide = hide;
    if (mode === 'always') show(); else setTimeout(() => { if (!R.srvDone) show(); }, SLOW_MS);

    // the clock: plays the queue (each visual step has a duration), faster once the server is done, and ends the run
    R.timer = setInterval(() => {
      const now = performance.now(), dt = now - R.last; R.last = now;
      $('.time').textContent = `${((now - R.t0) / 1000).toFixed(1)} s`;
      if (!R.shown) { if (R.srvDone) finish(); return; } // never shown (a quick build): nothing to play
      const left = R.queue.reduce((a, q) => a + q.dur, 0) + R.wait;
      // keep the drawing within ~3 s of the server; once it is done, play out the rest quickly (about half a second)
      const speed = R.srvDone ? Math.max(6, left / 450) : Math.max(1, left / 3000);
      R.wait -= dt * speed;
      while (R.wait <= 0 && R.queue.length) { const q = R.queue.shift(); try { q.run(); } catch (e) { console.warn('watch:', e); } R.wait += q.dur; }
      if (R.wait < 0) R.wait = 0;
      if (R.srvDone && !R.queue.length && R.wait <= 0) finish();
      if (document.hidden && R.srvDone) finish(); // a hidden tab draws no frames: don't hold the model back
    }, 30);

    const q = (dur, fn) => R.queue.push({ dur, run: fn });
    const now = (text, f = null) => { $('.now').textContent = text; if (f != null) $('.bar i').style.width = `${Math.round(clamp(f, 0, 1) * 100)}%`; };
    const stage = (s) => { R.stage = s; drawStages(); };
    const opAt = (i) => { if (i < 0) return; R.cur = i; R.seen.add(i); drawOps(); };

    function drawStages() {
      if (!R.shown) return;
      const order = ['bones', 'shapes', 'flesh', 'solids', 'skin', 'glb'], at = order.indexOf(R.stage), c = R.counts;
      const label = { bones: 'Bones', shapes: 'Shapes', flesh: `Flesh${c.groups ? ` ${c.group || 0}/${c.groups}` : ''}`, solids: `Solids${c.solids ? ` ${c.solid || 0}/${c.solids}` : ''}`, skin: 'Skin', glb: 'GLB' };
      $('.stages').innerHTML = order.filter((s) => s !== 'solids' || c.solids).map((s, i) => `<span class="${order.indexOf(s) < at ? 'done' : s === R.stage ? 'on' : ''}">${label[s]}</span>`).join('');
    }
    function drawOps() {
      if (!R.shown || !R.ops.length) return;
      const c = Math.max(0, R.cur), a = clamp(c - 2, 0, Math.max(0, R.ops.length - 6));
      $('ol').innerHTML = R.ops.slice(a, a + 6).map((t, k) => `<li class="${a + k === R.cur ? 'cur' : R.seen.has(a + k) ? 'seen' : ''}">#${a + k} ${esc(t)}</li>`).join('');
    }

    // ---- the drawing
    const boneLine = (b, color) => {
      const g = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(...b.h), new THREE.Vector3(...b.e)]);
      const l = new THREE.Line(g, new THREE.LineBasicMaterial({ color, depthTest: false, transparent: true, opacity: 0.9 })); l.renderOrder = 20;
      const p = new THREE.Points(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(...b.h)]), new THREE.PointsMaterial({ color, size: 6, sizeAttenuation: false, depthTest: false }));
      p.renderOrder = 21; l.add(p); l.userData.bone = true;
      return l;
    };
    const pop = (o) => { o.userData.born = performance.now(); o.scale.setScalar(0.001); };
    const boneCol = new Map(), colOf = (j) => { let c = boneCol.get(j); if (!c) boneCol.set(j, c = api.boneColor(j).convertSRGBToLinear()); return c; };
    R.animate = () => { // called each frame: grow new things in (about their own centre), fade replaced ghosts out
      const t = performance.now();
      for (const o of root.children) {
        const u = o.userData;
        if (u.born != null) {
          const k = clamp((t - u.born) / 180, 0, 1), e = 1 - (1 - k) ** 3;
          o.scale.setScalar(Math.max(0.001, e)); o.position.copy(u.pivot).multiplyScalar(1 - e);
          if (k >= 1) { delete u.born; o.position.set(0, 0, 0); o.scale.setScalar(1); }
        }
        if (u.fade != null && o.visible) { const f = clamp(1 - (t - u.fade) / 300, 0, 1); o.material.opacity = u.op0 * f; if (!f) o.visible = false; }
      }
    };
    // scale about the object's own centre (its geometry is in world space)
    const popAt = (o) => { pop(o); o.geometry.computeBoundingBox(); o.userData.pivot = o.geometry.boundingBox.getCenter(new THREE.Vector3()); o.position.copy(o.userData.pivot); };

    const handlers = {
      plan(e) {
        R.ops = e.ops; R.bones = e.bones;
        if (R.shown) api.showModel(false);
        for (const b of e.bones) { R.frameBox.expandByPoint(new THREE.Vector3(...b.h)); R.frameBox.expandByPoint(new THREE.Vector3(...b.e)); }
        const dur = clamp(1200 / Math.max(1, e.bones.length), 12, 70);
        e.bones.forEach((b, i) => q(dur, () => { stage('bones'); const l = boneLine(b, b.fx ? '#7fd1a0' : '#9fe0ff'); root.add(l); opAt(b.op); now(`bone ${b.n}${b.p ? ` (child of ${b.p})` : ''}`); }));
        if (R.shown && fresh) api.frame(R.frameBox.clone());
        now(`replaying ${e.ops.length} ops`, 0);
      },
      shapes(e) {
        R.counts.groups = e.groups.length; R.counts.solids = e.solids;
        const all = [];
        for (const G of e.groups) {
          R.groupOps.set(G.g, [...new Set(G.shapes.map((s) => s.op))]);
          const gb = new THREE.Box3();
          for (const s of G.shapes) {
            if (!s.m) continue;
            const geo = geometry(s.m, false);
            if (s.mode === 'add') { gb.union(geo.boundingBox); R.frameBox.union(geo.boundingBox); }
            all.push({ s, G, geo });
          }
          R.groupBox.set(G.g, gb);
        }
        if (R.shown && fresh) api.frame(R.frameBox.clone());
        all.sort((a, b) => a.s.k - b.s.k); // op order
        const dur = clamp(2600 / Math.max(1, all.length), 10, 80);
        for (const { s, G, geo } of all) q(dur, () => {
          stage('shapes');
          const mat = s.mode === 'subtract' ? new THREE.MeshBasicMaterial({ color: '#ff6b5b', wireframe: true, transparent: true, opacity: 0.55 })
            : new THREE.MeshStandardMaterial({ color: rgbColor(s.rgb), roughness: 0.85, transparent: true, opacity: s.mode === 'paint' ? 0.3 : 0.6, depthWrite: s.mode === 'add' });
          const m = new THREE.Mesh(geo, mat); m.userData.op0 = mat.opacity; popAt(m); root.add(m);
          if (!R.ghosts.has(G.g)) R.ghosts.set(G.g, []); R.ghosts.get(G.g).push(m);
          opAt(s.op); now(`${s.mode === 'add' ? 'add' : s.mode} ${s.kind}${s.id ? ` '${s.id}'` : ''} to flesh group '${G.g}'`);
        });
        now(`${all.length} shapes in ${e.groups.length} flesh groups`, 0);
      },
      mesh(e) {
        R.counts.group = e.i; stage('flesh');
        now(e.direct ? `meshing '${e.g}' (${e.i}/${e.n}) straight from its lofts` : `meshing '${e.g}' (${e.i}/${e.n}): ${fmtK(e.vox)} voxels x ${e.shapes} shapes`, 0);
        // the scan plane over this group (server time, not queue time)
        const gb = R.groupBox.get(e.g);
        if (R.scan) { root.remove(R.scan); R.scan.geometry.dispose(); R.scan.material.dispose(); R.scan = null; }
        if (gb && !gb.isEmpty() && !e.direct) {
          const sz = gb.getSize(new THREE.Vector3());
          R.scan = new THREE.Mesh(new THREE.PlaneGeometry(sz.x * 1.1 || 0.01, sz.z * 1.1 || 0.01), new THREE.MeshBasicMaterial({ color: '#e0a84a', transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false }));
          R.scan.rotation.x = -Math.PI / 2; R.scan.renderOrder = 15; R.scan.userData = { box: gb };
          const c = gb.getCenter(new THREE.Vector3()); R.scan.position.set(c.x, gb.min.y, c.z); root.add(R.scan);
        }
      },
      meshing(e) {
        $('.bar i').style.width = `${Math.round(e.f * 100)}%`;
        if (R.scan) { const b = R.scan.userData.box; R.scan.position.y = b.min.y + (b.max.y - b.min.y) * e.f; }
      },
      simplify(e) {
        stage('flesh');
        if (R.scan) { root.remove(R.scan); R.scan.geometry.dispose(); R.scan.material.dispose(); R.scan = null; }
        now(`simplifying '${e.g}': ${fmtK(e.raw)} -> ~${fmtK(e.budget)} triangles`, 1);
      },
      surface(e) {
        const geo = geometry(e.m);
        q(260, () => {
          stage('flesh');
          const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75 }));
          m.castShadow = true; root.add(m); R.real.set(e.g, m);
          for (const gm of R.ghosts.get(e.g) || []) { gm.userData.fade = performance.now(); gm.material.transparent = true; }
          const ops = R.groupOps.get(e.g) || []; for (const o of ops) R.seen.add(o); opAt(ops.at(-1) ?? -1);
          now(`flesh group '${e.g}': ${fmtK(geo.index.count / 3)} triangles`);
        });
      },
      solid(e) {
        R.counts.solids = e.n;
        const geo = e.m && geometry(e.m, false);
        q(clamp(1800 / Math.max(1, e.n), 6, 70), () => {
          stage('solids'); R.counts.solid = e.i + 1; drawStages();
          if (geo) { const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: rgbColor(e.rgb), roughness: 0.55, metalness: 0.1, flatShading: true })); m.castShadow = true; popAt(m); root.add(m); R.real.set(e.name, m); }
          opAt(e.op); now(`solid '${e.name}'${e.bone ? ` on ${e.bone}` : ''} (${e.i + 1}/${e.n})`);
        });
      },
      weights(e) { stage('skin'); now(`skin weights: ${e.part} (${e.i + 1}/${e.n})`, (e.i + 1) / e.n); },
      skinned(e) {
        // flash every part in its bones' colours (the Weights view's palette), then back
        const paint = [];
        for (const p of e.parts) {
          const m = R.real.get(p.name); if (!m) continue;
          const n = m.geometry.attributes.position.count, c = new Float32Array(n * 3);
          const dom = p.dom ? unb64(p.dom, Uint16Array) : null;
          for (let i = 0; i < n; i++) { const b = colOf(dom ? dom[i] : p.bone); c[i * 3] = b.r; c[i * 3 + 1] = b.g; c[i * 3 + 2] = b.b; }
          paint.push({ m, c });
        }
        const weightOps = R.ops.map((t, i) => [t, i]).filter(([t]) => /^(weight_edit|flesh_bone|smooth)/.test(t)).map(([, i]) => i);
        q(950, () => {
          stage('skin'); now('skin: each vertex in its strongest bone\'s colour');
          for (const o of weightOps) R.seen.add(o); if (weightOps.length) opAt(weightOps.at(-1));
          for (const { m, c } of paint) {
            m.userData.own = { attr: m.geometry.getAttribute('color'), mat: m.material.clone() };
            m.geometry.setAttribute('color', new THREE.BufferAttribute(c, 3)); m.material.vertexColors = true; m.material.color.set('#ffffff'); m.material.needsUpdate = true;
          }
        });
        q(300, () => {
          for (const { m } of paint) { const o = m.userData.own; if (o.attr) m.geometry.setAttribute('color', o.attr); else m.geometry.deleteAttribute('color'); m.material.dispose(); m.material = o.mat; }
        });
      },
      stage(e) { now(e.s === 'morphs' ? `blend shapes: ${e.n}` : e.s === 'marks' ? `marks: ${e.n}` : e.s); },
      built(e) { now(`built in ${(e.ms / 1000).toFixed(1)} s: ${fmtK(e.tris)} triangles`, 1); },
      export(e) {
        const clipOps = R.ops.map((t, i) => [t, i]).filter(([t]) => /^add_clip|^gesture|^import_clips/.test(t)).map(([, i]) => i);
        q(0, () => { stage('glb'); for (const o of clipOps) R.seen.add(o); if (clipOps.length) opAt(clipOps.at(-1)); });
        now(`writing the GLB${e.clips ? ` (${e.clips} clips)` : ''}${e.bake ? ', baking textures' : ''}`, 1);
      },
      error(e) { now(`build failed: ${e.msg}`); R.srvDone = 'error'; },
      cached() { R.srvDone = 'cached'; finish(); },
      done() { R.srvDone = 'done'; },
    };

    (async () => {
      const r = await fetch(`/api/doc/${name}/watch?h=${hash}${query ? '&' + query : ''}`, { signal: ctl.signal });
      const rd = r.body.getReader(), dec = new TextDecoder();
      let buf = '';
      for (;;) {
        const { value, done: end } = await rd.read();
        if (end) break;
        buf += dec.decode(value, { stream: true });
        let k;
        while ((k = buf.indexOf('\n\n')) >= 0) {
          const line = buf.slice(0, k); buf = buf.slice(k + 2);
          if (!line.startsWith('data: ')) continue;
          const e = JSON.parse(line.slice(6));
          try { handlers[e.t]?.(e); } catch (err) { console.warn('watch event', e.t, err); }
        }
      }
      if (!R.srvDone) R.srvDone = 'closed';
    })().catch((e) => { if (e.name !== 'AbortError') console.warn('watch:', e); R.srvDone ||= 'closed'; if (!R.shown) finish(); });
    return done;
  }

  return {
    start,
    get active() { return !!run?.shown && !box.hidden; },
    frame() { run?.animate?.(); },
    // the finished model is in the scene: take the drawing away
    finish() { if (run) { run.ended = true; run.hide(); run = null; } },
    // the load failed or was superseded: put the old model back
    abort() { run?.cancel(); run = null; },
  };
}
