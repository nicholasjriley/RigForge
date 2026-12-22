// Text views of the built model for models that can't see images: front, side and top silhouettes as letters, one
// letter per bone (or per part), the nearest surface winning, all three at one scale so proportions compare.
//   front: looking at the model's face; its left (+X) on the right of the picture
//   side:  from its right (-X); its front (+Z) on the right of the picture
//   top:   looking down; its front toward the top of the picture, its left (+X) on the left
// A character cell is twice as tall as it is wide (monospace), so each row covers two columns' worth of height.
const SYMS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
const VIEWS = {
  front: { h: (p) => p[0], v: (p) => p[1], depth: (p) => p[2] },
  side: { h: (p) => p[2], v: (p) => p[1], depth: (p) => -p[0] },
  top: { h: (p) => -p[0], v: (p) => p[2], depth: (p) => p[1] },
};
const vtx = (P, i) => [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]];
function dominant(p, i) { let j = -1, w = 0; for (let q = 0; q < 4; q++) if (p.weights[i * 4 + q] > w) { w = p.weights[i * 4 + q]; j = p.joints[i * 4 + q]; } return j; }

// built: a build result (bind pose). opts: views ['front','side','top'], cols (the widest view's width), by 'bone'|'part'.
export function asciiViews(built, { views = ['front', 'side', 'top'], cols = 56, by = 'bone' } = {}) {
  views = [views].flat().map((v) => String(v).toLowerCase());
  for (const v of views) if (!VIEWS[v]) throw new Error(`look view '${v}': front, side or top`);
  // triangles with their group
  const tris = [], groupOf = new Map();
  for (const p of built.parts) {
    for (let t = 0; t < p.indices.length; t += 3) {
      const g = by === 'part' ? p.name : p.rigid || (p.weights ? built.bones[dominant(p, p.indices[t])]?.name : null) || p.name;
      tris.push([vtx(p.positions, p.indices[t]), vtx(p.positions, p.indices[t + 1]), vtx(p.positions, p.indices[t + 2]), g]);
    }
  }
  if (!tris.length) throw new Error('nothing built yet: add solids or flesh first');
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const t of tris) for (let k = 0; k < 3; k++) for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], t[k][a]); hi[a] = Math.max(hi[a], t[k][a]); }
  const span = Math.max(hi[0] - lo[0], hi[2] - lo[2], (hi[1] - lo[1]) / 2, 1e-6);
  const cw = span / cols, ch = cw * 2; // cell width and height in metres
  const counts = new Map(), grids = {};
  for (const name of views) {
    const V = VIEWS[name];
    const P = (p) => [V.h(p), V.v(p), V.depth(p)];
    let h0 = Infinity, h1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (const t of tris) for (let k = 0; k < 3; k++) { const q = P(t[k]); h0 = Math.min(h0, q[0]); h1 = Math.max(h1, q[0]); v0 = Math.min(v0, q[1]); v1 = Math.max(v1, q[1]); }
    const W = Math.max(1, Math.ceil((h1 - h0) / cw - 1e-9)), H = Math.max(1, Math.ceil((v1 - v0) / ch - 1e-9));
    const zb = new Float64Array(W * H).fill(-Infinity), gb = new Array(W * H).fill(null);
    const put = (c, r, z, g) => { if (c < 0 || r < 0 || c >= W || r >= H) return; const i = r * W + c; if (z > zb[i]) { zb[i] = z; gb[i] = g; } };
    for (const t of tris) {
      const a = P(t[0]), b = P(t[1]), c = P(t[2]);
      // to cell coordinates (column from the left, row from the top)
      const X = (q) => (q[0] - h0) / cw, Y = (q) => (v1 - q[1]) / ch;
      const ax = X(a), ay = Y(a), bx = X(b), by2 = Y(b), cx = X(c), cy = Y(c);
      const den = (by2 - cy) * (ax - cx) + (cx - bx) * (ay - cy);
      const c0 = Math.max(0, Math.floor(Math.min(ax, bx, cx))), c1 = Math.min(W - 1, Math.floor(Math.max(ax, bx, cx)));
      const r0 = Math.max(0, Math.floor(Math.min(ay, by2, cy))), r1 = Math.min(H - 1, Math.floor(Math.max(ay, by2, cy)));
      let any = false;
      if (Math.abs(den) > 1e-12) {
        for (let r = r0; r <= r1; r++) for (let col = c0; col <= c1; col++) {
          const px = col + 0.5, py = r + 0.5;
          const w0 = ((by2 - cy) * (px - cx) + (cx - bx) * (py - cy)) / den, w1 = ((cy - ay) * (px - cx) + (ax - cx) * (py - cy)) / den, w2 = 1 - w0 - w1;
          if (w0 < -1e-9 || w1 < -1e-9 || w2 < -1e-9) continue;
          put(col, r, w0 * a[2] + w1 * b[2] + w2 * c[2], t[3]); any = true;
        }
      }
      if (!any) put(Math.floor((ax + bx + cx) / 3), Math.floor((ay + by2 + cy) / 3), Math.max(a[2], b[2], c[2]), t[3]); // thin parts still show
    }
    for (const g of gb) if (g != null) counts.set(g, (counts.get(g) || 0) + 1);
    grids[name] = { W, H, gb, h0, h1, v0, v1 };
  }
  // symbols: the groups that cover the most cells get letters; the rest share '+'
  const order = [...counts].sort((a, b) => b[1] - a[1]).map(([g]) => g);
  const sym = new Map(order.slice(0, SYMS.length).map((g, i) => [g, SYMS[i]]));
  const AX = { front: ['x', 'y'], side: ['z', 'y'], top: ['-x', 'z'] };
  const out = [`one column = ${(cw * 100).toFixed(1)} cm, one row = ${(ch * 100).toFixed(1)} cm; model box x ${lo[0].toFixed(2)}..${hi[0].toFixed(2)}, y ${lo[1].toFixed(2)}..${hi[1].toFixed(2)}, z ${lo[2].toFixed(2)}..${hi[2].toFixed(2)} m ('.' = empty)`];
  for (const name of views) {
    const { W, H, gb, h0, h1, v0, v1 } = grids[name], [ha, va] = AX[name];
    const how = { front: "front view (its left, +X, on the right)", side: 'side view from its right (its front, +Z, on the right)', top: 'top view (its front, +Z, up; its left, +X, on the left)' }[name];
    out.push('', `${how}: across ${ha} ${(name === 'top' ? -h1 : h0).toFixed(2)}..${(name === 'top' ? -h0 : h1).toFixed(2)}, down ${va} ${v1.toFixed(2)}..${v0.toFixed(2)}`);
    for (let r = 0; r < H; r++) { let line = ''; for (let c = 0; c < W; c++) { const g = gb[r * W + c]; line += g == null ? '.' : sym.get(g) || '+'; } out.push(line); }
  }
  const legend = order.slice(0, SYMS.length).map((g) => `${sym.get(g)} ${g}`);
  out.push('', `${by === 'part' ? 'parts' : 'bones'}: ${legend.join(', ')}${order.length > SYMS.length ? `; + = ${order.length - SYMS.length} more` : ''}`);
  return out.join('\n');
}
