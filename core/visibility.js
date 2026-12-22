// E-06 visibility tracks: add_clip {visible: {<solid or glob>: [[t, true|false], ...]}}.
// A part shows or hides by the scale of a bone only it rides (scale 0 = gone; every engine plays that). The op makes
// that bone itself - a "vis bone": a leaf child of the part's bone with the same head and tail, out of skinning
// (noSkin), flagged vis - moves the matched solids onto it and compiles the track to STEP scale keys (a switch, not a
// fade). settings {nodeVisibility: true} also writes KHR_node_visibility on the parts' mesh nodes and, per clip, a
// KHR_animation_pointer track of their `visible` (patchVisibility below); the scale keys stay as the fallback.
// Rest state of a new vis bone: visibleRest, else hidden when the track starts false (a flash that appears) and shown
// when it starts true (a panel that drops away). A later clip toggling the same parts reuses the bone; toggling only
// some of them splits them onto a bone of their own, with the scale tracks the clips already had copied over.
import { closestName } from './math.js';

const globRe = (s) => new RegExp('^' + String(s).replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.') + '$');
const on = (v) => v === true || v === 1;
const list = (a, n = 8) => a.slice(0, n).join(', ') + (a.length > n ? ` +${a.length - n} more` : '');

// [[t, bool], ...] -> scale keys that switch: the old value is held until 1 ms before each change (as lights do)
export function stepScaleKeys(keys) {
  const out = [];
  keys.forEach(([t, v], i) => {
    const s = on(v) ? 1 : 0, was = i ? (on(keys[i - 1][1]) ? 1 : 0) : s;
    if (i && was !== s && t - keys[i - 1][0] > 0.002) out.push([t - 0.001, was]);
    out.push([t, s]);
  });
  return out;
}

// a bone name from the pattern: 'door_*' -> vis_door, 'hatch.L' -> vis_hatch.L
function visName(state, pat, parent, multi) {
  const m = /^(.*?)(\.[LR])?$/.exec(String(pat).replace(/[*?]/g, '').replace(/[^A-Za-z0-9_.]+/g, '_'));
  let stem = m[1].replace(/^[_.]+|[_.]+$/g, '') || 'part', side = m[2] || '';
  if (multi) { const q = /^(.*?)(\.[LR])?$/.exec(parent); stem += `_${q[1]}`; side = side || q[2] || ''; }
  const taken = new Set([...state.bones.map((b) => b.name)]);
  let name = `vis_${stem}${side}`, k = 2;
  while (taken.has(name)) name = `vis_${stem}_${k++}${side}`;
  return name;
}

// every clip (and the base copies kept in layered clips) that scales bone `from`: scale `to` the same way
function copyScaleTracks(state, from, to) {
  const walk = (c) => { if (!c) return; if (c.scales?.[from]) c.scales[to] = structuredClone(c.scales[from]); walk(c.layerOn); };
  for (const c of state.clips) walk(c);
}

// add_clip apply: validates p.visible, makes / reuses / splits vis bones, writes their tracks into p.scales.
// Returns { bone: [solids] } for the op's reply.
export function applyVisible(state, p) {
  const spec = p.visible;
  if (!spec || typeof spec !== 'object' || Array.isArray(spec) || !Object.keys(spec).length) throw new Error("add_clip.visible: {solidOrPattern: [[time, true|false], ...]}, e.g. {hatch: [[0, true], [0.5, false]]} (* and ? are wildcards)");
  if (p.visibleRest != null && !['hidden', 'shown'].includes(p.visibleRest)) throw new Error(`add_clip.visibleRest: 'hidden' or 'shown', got ${JSON.stringify(p.visibleRest)}`);
  const scales = { ...(p.scales || {}) }, mine = new Set(), out = {};
  for (const [pat, keys] of Object.entries(spec)) {
    if (!Array.isArray(keys) || !keys.length || keys.some((k, i) => !Array.isArray(k) || k.length !== 2 || !Number.isFinite(k[0]) || ![true, false, 0, 1].includes(k[1]) || (i && k[0] < keys[i - 1][0])))
      throw new Error(`add_clip.visible.${pat}: [[time, true or false], ...] with increasing times, e.g. [[0, true], [0.5, false]]`);
    const re = globRe(pat), hits = state.solids.filter((s) => re.test(s.name));
    if (!hits.length) {
      const groups = [...new Set(state.shapes.filter((s) => (s.mode || 'add') !== 'subtract' && !s.paint).map((s) => s.group || 'body'))].filter((g) => re.test(g));
      if (groups.length) throw new Error(`add_clip.visible: '${pat}' is flesh (${list(groups)}), skinned over its bones, and a visibility track hides a part by scaling a bone only that part rides. Make it a solid on a bone (add_solid {bone}, or add_shape {rigid:true} pieces as solids), or fade flesh with a morph (add_morph) instead`);
      const h = closestName(pat, state.solids.map((s) => s.name));
      throw new Error(`add_clip.visible: '${pat}' matches no solid${h ? `; did you mean '${h}'?` : `. Solids: ${list(state.solids.map((s) => s.name), 20) || '(none)'}`} (* and ? are wildcards)`);
    }
    const loose = hits.filter((s) => !s.bone);
    if (loose.length) throw new Error(`add_clip.visible '${pat}': ${list(loose.map((s) => s.name))} ride${loose.length > 1 ? '' : 's'} no bone (skinned solids): give ${loose.length > 1 ? 'them' : 'it'} one first, edit_solid {name:'${loose[0].name}', set:{bone:'...'}}`);
    const byBone = new Map();
    for (const s of hits) byBone.set(s.bone, [...(byBone.get(s.bone) || []), s]);
    const track = stepScaleKeys(keys);
    for (const [bn, set] of byBone) {
      const G = state.bones.find((b) => b.name === bn);
      if (!G) throw new Error(`add_clip.visible '${pat}': solid '${set[0].name}' rides bone '${bn}', which does not exist`);
      let V = G;
      if (!(G.vis && state.solids.filter((s) => s.bone === bn).length === set.length)) {
        const P = G.vis ? state.bones.find((b) => b.name === G.parent) : G; // (vis bones stay one level under the real bone)
        const hidden = G.vis ? !!G.hideAtRest : p.visibleRest ? p.visibleRest === 'hidden' : !on(keys[0][1]);
        V = { name: visName(state, pat, P.name, byBone.size > 1), parent: P.name, head: [...P.head], tail: [...P.tail], vis: true, noSkin: true, ...(hidden ? { hideAtRest: true } : {}) };
        state.bones.push(V);
        if (G.vis) { copyScaleTracks(state, G.name, V.name); if (scales[G.name] && !mine.has(G.name)) scales[V.name] = structuredClone(scales[G.name]); }
        for (const s of set) {
          s.bone = V.name;
          const lit = s.lamp && state.bones.find((b) => b.name === s.lamp.bone);
          if (lit) lit.parent = V.name; // (a switchable light's glow copy hides with it)
        }
      } else if (p.visibleRest) { if (p.visibleRest === 'hidden') V.hideAtRest = true; else delete V.hideAtRest; }
      if (mine.has(V.name)) throw new Error(`add_clip.visible: '${pat}' toggles ${list(set.map((s) => s.name))}, which another entry of this op toggles too: give each part one track`);
      mine.add(V.name);
      scales[V.name] = track;
      out[V.name] = set.map((s) => s.name);
    }
  }
  p.scales = scales;
  // a glow copy hangs under the vis bone: scale it with its parent, as glTF does
  if (p.scaleChildren == null && state.bones.some((b) => mine.has(b.parent))) p.scaleChildren = true;
  return out;
}

// ---- export: KHR_node_visibility + KHR_animation_pointer (settings.nodeVisibility) ----
// visBones(state): the vis bones, or null when the setting is off or there are none
export function visBones(state) {
  if (!state.settings?.nodeVisibility) return null;
  const v = state.bones.filter((b) => b.vis);
  return v.length ? new Map(v.map((b) => [b.name, { hidden: !!b.hideAtRest }])) : null;
}

// nodes: [[meshNodeName, visBoneName], ...] (every level's mesh node of each toggled part); bones: visBones(state).
// Each mesh node gets {visible: its rest state}; each clip whose scale track keys a vis bone gets a STEP bool track of
// `visible` on that bone's mesh nodes, read from that very scale track (scale above 0 = shown), so the two never disagree.
export function patchVisibility(glb, { nodes, bones }) {
  const buf = Buffer.from(glb), jsonLen = buf.readUInt32LE(12), json = JSON.parse(buf.toString('utf8', 20, 20 + jsonLen).replace(/\s+$/, ''));
  const rest = buf.subarray(20 + jsonLen), binLen = rest.length >= 8 ? rest.readUInt32LE(0) : 0;
  const bin0 = binLen ? rest.subarray(8, 8 + binLen) : Buffer.alloc(0);
  const at = (n) => (json.nodes || []).findIndex((x) => x.name === n);
  const meshOf = new Map(), report = { nodes: 0, tracks: 0, missing: [] };
  for (const [nm, bn] of nodes) {
    const i = at(nm);
    if (i < 0) { report.missing.push(nm); continue; }
    const n = json.nodes[i];
    n.extensions = { ...(n.extensions || {}), KHR_node_visibility: { visible: !bones.get(bn)?.hidden } };
    meshOf.set(bn, [...(meshOf.get(bn) || []), i]);
    report.nodes++;
  }
  if (!report.nodes) return { bytes: glb, report };
  const used = json.buffers?.[0]?.byteLength ?? bin0.length, chunks = [bin0.subarray(0, used)];
  let size = used;
  const append = (u8) => { const pad = (4 - (size % 4)) % 4; if (pad) { chunks.push(Buffer.alloc(pad)); size += pad; } const off = size; chunks.push(Buffer.from(u8)); size += u8.length; return off; };
  for (const anim of json.animations || []) {
    for (const [bn, ids] of meshOf) {
      const bi = at(bn), ch = anim.channels.find((c) => c.target?.node === bi && c.target?.path === 'scale');
      if (!ch) continue; // (this clip leaves the part at its rest state)
      const smp = anim.samplers[ch.sampler], A = json.accessors[smp.output], bv = json.bufferViews[A.bufferView];
      const o0 = (bv.byteOffset || 0) + (A.byteOffset || 0), stride = bv.byteStride || 12, vals = new Uint8Array(A.count);
      for (let f = 0; f < A.count; f++) { const o = o0 + f * stride; vals[f] = Math.max(bin0.readFloatLE(o), bin0.readFloatLE(o + 4), bin0.readFloatLE(o + 8)) > 1e-3 ? 1 : 0; }
      const off = append(vals);
      json.bufferViews.push({ buffer: 0, byteOffset: off, byteLength: vals.length });
      json.accessors.push({ bufferView: json.bufferViews.length - 1, componentType: 5121, count: vals.length, type: 'SCALAR' });
      anim.samplers.push({ input: smp.input, output: json.accessors.length - 1, interpolation: 'STEP' });
      for (const ni of ids) anim.channels.push({ sampler: anim.samplers.length - 1, target: { path: 'pointer', extensions: { KHR_animation_pointer: { pointer: `/nodes/${ni}/extensions/KHR_node_visibility/visible` } } } });
      report.tracks += ids.length;
    }
  }
  json.extensionsUsed = [...new Set([...(json.extensionsUsed || []), 'KHR_node_visibility', ...(report.tracks ? ['KHR_animation_pointer'] : [])])];
  let bin = Buffer.concat(chunks);
  if (json.buffers?.[0]) json.buffers[0].byteLength = bin.length;
  if (bin.length % 4) bin = Buffer.concat([bin, Buffer.alloc(4 - (bin.length % 4))]);
  let js = Buffer.from(JSON.stringify(json), 'utf8');
  if (js.length % 4) js = Buffer.concat([js, Buffer.alloc(4 - (js.length % 4), 0x20)]);
  const head = Buffer.alloc(20), bh = Buffer.alloc(8);
  head.write('glTF', 0, 'ascii'); head.writeUInt32LE(2, 4); head.writeUInt32LE(20 + js.length + (bin.length ? 8 + bin.length : 0), 8);
  head.writeUInt32LE(js.length, 12); head.write('JSON', 16, 'ascii');
  bh.writeUInt32LE(bin.length, 0); bh.write('BIN\0', 4, 'ascii');
  return { bytes: new Uint8Array(Buffer.concat(bin.length ? [head, js, bh, bin] : [head, js])), report };
}
