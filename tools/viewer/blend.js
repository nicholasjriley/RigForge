// Mixes a model's clips: one clip (or several, crossfading) underneath, others laid over parts of the body.
//   const p = makePlayer(root, clips);  p.play(recipe);  p.pose(t);       pose is a pure function of t, so several copies
// of a model (its LOD levels) stay in step, and a test can look at any moment. Recipes: see tools/viewer/models.mjs.
// Every clip is cut into sub-clips by the share of each bone's track it may drive; the shares of a bone always add up to 1.
import * as THREE from 'three';

const clean = (n) => THREE.PropertyBinding.sanitizeNodeName(n), ease = (x) => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); };
const boneOf = (track) => track.name.slice(0, track.name.lastIndexOf('.'));
const mod = (a, n) => ((a % n) + n) % n;

export function recipeOf(clipName) { return { name: clipName, base: clipName }; }

export function makePlayer(root, clips) {
  const mixer = new THREE.AnimationMixer(root), byName = new Map(clips.map((c) => [c.name, c])), parts = new Map();
  let now = null;
  const need = (n) => { const c = byName.get(n); if (!c) throw new Error(`no clip '${n}'`); return c; };
  const under = (names, k, out) => { for (const n of names || []) { const b = root.getObjectByName(clean(n)); if (!b) throw new Error(`no bone '${n}'`); if (k === 1) b.traverse((o) => out.set(o.name, 1)); else out.set(b.name, k); } return out; };

  function compile(r) {
    const base = typeof r.base === 'string' ? [need(r.base)] : (r.base.speed || r.base.steps.map((s) => s[0])).map(need), only = [...new Set(base)];
    const over = (r.over || []).map((o) => ({ ...o, src: need(o.clip), reach: o.on ? under(o.on, 1, under(o.soft, 0.5, new Map())) : null, fade: o.fade ?? 0.22 }));
    // which layer drives a track, and how strongly: the last one that has the track and reaches the bone
    const owner = new Map();
    over.forEach((o, i) => { for (const t of o.src.tracks) { const k = o.reach ? o.reach.get(boneOf(t)) : 1; if (k) owner.set(t.name, [i, k]); } });
    const acts = [];
    const cut = (clip, tag, keep, weight) => {
      const g = new Map();
      for (const t of clip.tracks) { const w = keep(t); if (w == null) continue; if (!g.has(w)) g.set(w, []); g.get(w).push(t); }
      for (const [w, tracks] of g) { const a = mixer.clipAction(new THREE.AnimationClip(`${tag}|${clip.name}|${w}`, clip.duration, tracks)); a.play(); acts.push({ a, clip, weight: (s) => weight(s, w) }); }
    };
    for (const c of only) cut(c, 'base', (t) => (owner.has(t.name) ? owner.get(t.name).join(',') : ''), (s, w) => { const [i, k] = w ? w.split(',').map(Number) : [-1, 0]; return (s.base.get(c)?.w || 0) * (1 - (i < 0 ? 0 : k * s.over[i].w)); });
    over.forEach((o, i) => cut(o.src, `over${i}`, (t) => { const w = owner.get(t.name); return w && w[0] === i ? w[1] : null; }, (s, k) => k * s.over[i].w));
    return { r, only, over, acts };
  }

  // where each clip is, and how much it counts, at time t
  function state(c, t, speed) {
    const b = c.r.base, base = new Map(), put = (clip, w, time) => { const o = base.get(clip); if (!o) base.set(clip, { w, time }); else { if (w > o.w) o.time = time; o.w += w; } };
    if (typeof b === 'string') { const d = c.only[0].duration; put(c.only[0], 1, c.r.once ? Math.min(mod(t, d + 0.8), d) : mod(t, d)); }
    else if (b.speed) { // walk and run keep their feet together: both are at the same share of their stride
      const list = b.speed.map(need), at = Math.min(list.length - 1, Math.max(0, speed * (list.length - 1))), i = Math.min(list.length - 2, Math.floor(at)), f = ease(at - i), phase = c.phase ?? 0;
      for (const [j, w] of [[i, 1 - f], [i + 1, f]]) if (w > 0) put(list[j], w, j === 0 ? mod(t, list[0].duration) : phase * list[j].duration);
    } else {
      const total = b.steps.reduce((s, x) => s + x[1], 0); let u = mod(t, total), k = 0; while (u >= b.steps[k][1]) { u -= b.steps[k][1]; k = (k + 1) % b.steps.length; }
      const cur = need(b.steps[k][0]), fade = b.steps[k][2] ?? b.fade ?? 0.35, pk = (k + b.steps.length - 1) % b.steps.length, prev = need(b.steps[pk][0]), w = fade ? ease(u / fade) : 1, hold = (cl, x) => (cl.userData?.once ? Math.min(x, cl.duration) : mod(x, cl.duration));
      if (w < 1 && (t >= total || k > 0)) { put(prev, 1 - w, hold(prev, b.steps[pk][1] + u)); put(cur, w, hold(cur, u)); } else put(cur, 1, hold(cur, u));
    }
    const over = c.over.map((o) => { const d = o.src.duration; if (o.every == null) return { w: 1, time: mod(t, d) };
      const u = mod(t - (o.wait || 0), d + o.every); return t < (o.wait || 0) || u > d ? { w: 0, time: d } : { w: Math.min(ease(u / o.fade), ease((d - u) / o.fade)), time: u }; });
    return { base, over };
  }

  return {
    play(r) { if (!parts.has(r)) { mixer.stopAllAction(); parts.set(r, compile(r)); } now = parts.get(r); for (const c of parts.values()) for (const x of c.acts) { x.a.enabled = c === now; x.a.setEffectiveWeight(0); } now.phase = 0; now.last = 0; },
    pose(t, speed = 0.5, from = null) { // from: {recipe, t, w}: the blend being left, fading out
      const set = (c, time, k) => {
        if (c.r.base.speed) { const L = c.r.base.speed.map(need), at = speed * (L.length - 1), i = Math.min(L.length - 2, Math.floor(at)), f = at - i, d = i === 0 ? L[1].duration : L[i].duration * (1 - f) + L[i + 1].duration * f; c.phase = mod((c.phase || 0) + (time - (c.last ?? time)) / d, 1); c.last = time; }
        const s = state(c, time, speed);
        for (const x of c.acts) { const w = x.weight(s) * k, src = x.a.getClip().name.startsWith('base') ? s.base.get(x.clip) : s.over[Number(x.a.getClip().name.match(/^over(\d+)/)[1])]; if (!x.a.isRunning()) x.a.play(); x.a.enabled = w > 0; x.a.setEffectiveWeight(w); x.a.time = Math.min(src?.time ?? 0, x.clip.duration - 1e-4); }
      };
      const old = from && parts.get(from.recipe), k = old && old !== now ? ease(from.w) : 0;
      if (old && old !== now) set(old, from.t, k);
      set(now, t, 1 - k); mixer.update(0);
    },
    duration: (r) => (typeof r.base === 'string' ? need(r.base).duration : r.base.steps ? r.base.steps.reduce((s, x) => s + x[1], 0) : 0),
    weights: () => now.acts.map((x) => [x.a.getClip().name, x.a.getEffectiveWeight(), x.a.time]),
  };
}
