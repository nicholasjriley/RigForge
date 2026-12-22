// A stroke font for add_text: every glyph is a few polylines on a 4 x 6 grid (x right, y up, the baseline at 0).
// Strokes get a width and octagon joints, so letters come out as hard-surface block capitals with chamfered
// corners. Plain JS with no imports: the build uses it to make the outline, and the viewer imports it
// (served at /font.js) to draw the ghost before the text is placed.

// polylines split by '|', points 'x,y' split by spaces; w = advance width in grid units (default 4)
const G = {
  A: '0,0 2,6 4,0|1,3 3,3',
  B: '0,0 0,6 3,6 4,5 4,4 3,3 0,3|3,3 4,2 4,1 3,0 0,0',
  C: '4,1 3,0 1,0 0,1 0,5 1,6 3,6 4,5',
  D: '0,0 0,6 3,6 4,5 4,1 3,0 0,0',
  E: '4,0 0,0 0,6 4,6|0,3 3,3',
  F: '0,0 0,6 4,6|0,3 3,3',
  G: '4,5 3,6 1,6 0,5 0,1 1,0 3,0 4,1 4,3 2,3',
  H: '0,0 0,6|4,0 4,6|0,3 4,3',
  I: { s: '0,0 2,0|1,0 1,6|0,6 2,6', w: 2 },
  J: '0,1 1,0 3,0 4,1 4,6|2,6 4,6',
  K: '0,0 0,6|4,6 0,2|2,4 4,0',
  L: '0,6 0,0 4,0',
  M: { s: '0,0 0,6 2.5,3 5,6 5,0', w: 5 },
  N: '0,0 0,6 4,0 4,6',
  O: '1,0 0,1 0,5 1,6 3,6 4,5 4,1 3,0 1,0',
  P: '0,0 0,6 3,6 4,5 4,4 3,3 0,3',
  Q: '1,0 0,1 0,5 1,6 3,6 4,5 4,1 3,0 1,0|2.5,1.5 4,0',
  R: '0,0 0,6 3,6 4,5 4,4 3,3 0,3|2,3 4,0',
  S: '4,5 3,6 1,6 0,5 0,4 1,3 3,3 4,2 4,1 3,0 1,0 0,1',
  T: '0,6 4,6|2,0 2,6',
  U: '0,6 0,1 1,0 3,0 4,1 4,6',
  V: '0,6 2,0 4,6',
  W: { s: '0,6 1,0 2.5,4 4,0 5,6', w: 5 },
  X: '0,0 4,6|0,6 4,0',
  Y: '0,6 2,3 4,6|2,3 2,0',
  Z: '0,6 4,6 0,0 4,0',
  0: '1,0 0,1 0,5 1,6 3,6 4,5 4,1 3,0 1,0|1,1.5 3,4.5',
  1: { s: '0,4 2,6 2,0|0,0 4,0', w: 4 },
  2: '0,5 1,6 3,6 4,5 4,4 0,0 4,0',
  3: '0,5 1,6 3,6 4,5 4,4 3,3 1,3|3,3 4,2 4,1 3,0 1,0 0,1',
  4: '3,0 3,6 0,2 4,2',
  5: '4,6 0,6 0,4 3,4 4,3 4,1 3,0 1,0 0,1',
  6: '4,5 3,6 1,6 0,5 0,1 1,0 3,0 4,1 4,2 3,3 0,3',
  7: '0,6 4,6 1,0',
  8: '1,3 0,4 0,5 1,6 3,6 4,5 4,4 3,3 1,3 0,2 0,1 1,0 3,0 4,1 4,2 3,3',
  9: '4,3 1,3 0,4 0,5 1,6 3,6 4,5 4,1 3,0 1,0 0,1',
  ' ': { s: '', w: 2 },
  '.': { s: '0,0', w: 0 },
  ',': { s: '0.3,0 -0.3,-1', w: 0 },
  ':': { s: '0,1|0,4', w: 0 },
  ';': { s: '0,4|0.3,1 -0.3,0', w: 0 },
  '!': { s: '0,0|0,2 0,6', w: 0 },
  '?': '0,5 1,6 3,6 4,5 4,4 2,3 2,2|2,0',
  "'": { s: '0,6 0,4', w: 0 },
  '"': { s: '0,6 0,4|1.5,6 1.5,4', w: 1.5 },
  '-': { s: '0,3 3,3', w: 3 },
  '+': '0,3 4,3|2,1 2,5',
  '=': '0,2 4,2|0,4 4,4',
  '_': '0,0 4,0',
  '/': '0,0 4,6',
  '*': '2,1 2,5|0,2 4,4|0,4 4,2',
  '#': '1,0 1,6|3,0 3,6|0,2 4,2|0,4 4,4',
  '%': '0,0 4,6|0,6 0,5|4,0 4,1',
  '(': { s: '1,0 0,1 0,5 1,6', w: 1 },
  ')': { s: '0,0 1,1 1,5 0,6', w: 1 },
  '<': { s: '3,0 0,3 3,6', w: 3 },
  '>': { s: '0,0 3,3 0,6', w: 3 },
  '&': '4,0 1,4 1,5 2,6 3,5 3,4 0,2 0,1 1,0 2,0 4,2',
  '^': '0,4 2,6 4,4',
};
const GLYPHS = Object.fromEntries(Object.entries(G).map(([c, g]) => {
  const { s, w = 4 } = typeof g === 'string' ? { s: g } : g;
  return [c, { w, lines: s ? s.split('|').map((l) => l.trim().split(/\s+/).map((q) => q.split(',').map(Number))) : [] }];
}));
export const TEXT_CHARS = Object.keys(GLYPHS).join('');

// Letters the font has, after upper-casing; throws on any it hasn't, naming them.
export function checkText(text) {
  if (typeof text !== 'string' || !text.trim()) throw new Error('text: a non-empty string');
  const bad = [...new Set([...text.toUpperCase()].filter((c) => c !== '\n' && !GLYPHS[c]))];
  if (bad.length) throw new Error(`text: no glyph for ${bad.map((c) => JSON.stringify(c)).join(', ')}. The font has A-Z (lower case comes out as capitals), 0-9 and ${TEXT_CHARS.slice(36).replace(' ', '')} plus space and newlines`);
}

// Outline of `text` in the local XY plane, centred on the origin: a list of convex CCW polygons (one per stroke
// segment and one octagon per joint) whose union is the lettering, plus its full width and height.
// height = cap height of the letters, outside edge to outside edge; weight = stroke width as a share of it.
// chamfer false (add_text chamfer:false, the low-triangle letter): no octagon joints; each stroke runs r past its ends
// with square caps, so a right-angle corner is one sharp vertex instead of three or four, about a third fewer triangles.
export function textPolygons(text, { height = 0.05, weight = 0.15, spacing = 1, align = 'center', lineSpacing = 1.6, chamfer = true } = {}) {
  checkText(text);
  const sw = height * weight, u = (height - sw) / 6, r = sw / 2;
  const gap = 2 * spacing; // grid units between letters
  const oct = (x, y) => { // inradius r: flat sides line up with a stroke's edges
    const R = r / Math.cos(Math.PI / 8), out = [];
    for (let k = 0; k < 8; k++) { const a = Math.PI / 8 + (k * Math.PI) / 4; out.push([x + R * Math.cos(a), y + R * Math.sin(a)]); }
    return out;
  };
  const rect = (a, b) => {
    const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy);
    if (L < 1e-9) return null;
    const nx = (-dy / L) * r, ny = (dx / L) * r;
    if (!chamfer) { const ex = (dx / L) * r, ey = (dy / L) * r; a = [a[0] - ex, a[1] - ey]; b = [b[0] + ex, b[1] + ey]; } // square caps
    return [[a[0] - nx, a[1] - ny], [b[0] - nx, b[1] - ny], [b[0] + nx, b[1] + ny], [a[0] + nx, a[1] + ny]];
  };
  const dot = (x, y) => [[x - r, y - r], [x + r, y - r], [x + r, y + r], [x - r, y + r]]; // a lone point, square
  const lines = text.toUpperCase().split('\n');
  const widthOf = (line) => { let w = 0; [...line].forEach((c, i) => { w += GLYPHS[c].w + (i ? gap : 0); }); return w * u; };
  const widths = lines.map(widthOf), W = Math.max(...widths);
  const pitch = height * lineSpacing, H = height + pitch * (lines.length - 1);
  const polys = [];
  lines.forEach((line, li) => {
    let x = align === 'left' ? -W / 2 : align === 'right' ? W / 2 - widths[li] : -widths[li] / 2;
    const y0 = H / 2 - height - li * pitch; // the line's bottom outside edge
    for (const c of line) {
      const g = GLYPHS[c];
      for (const pl of g.lines) {
        const pts = pl.map(([gx, gy]) => [x + gx * u, y0 + r + gy * u]);
        if (chamfer) for (const p of pts) polys.push(oct(p[0], p[1]));
        else if (pts.length === 1) polys.push(dot(pts[0][0], pts[0][1]));
        for (let i = 1; i < pts.length; i++) { const q = rect(pts[i - 1], pts[i]); if (q) polys.push(q); }
      }
      x += (g.w + gap) * u;
    }
  });
  // the outside edge reaches r past the grid at both ends of each line
  return { polys, width: W + sw, height: H };
}

// Rotation (quaternion [x,y,z,w]) that turns the text's local frame so its face (+Z) points along `facing` and it
// reads upright: the letters' up is world +Y, or, on a face that looks up or down, away from the viewer (-Z / +Z).
export function textQuat(facing) {
  const z = normalize(facing);
  const up = Math.abs(z[1]) > 0.95 ? [0, 0, -Math.sign(z[1])] : [0, 1, 0];
  const x = normalize(cross(up, z)), y = cross(z, x);
  // rotation matrix columns x, y, z -> quaternion
  const m00 = x[0], m11 = y[1], m22 = z[2], t = m00 + m11 + m22;
  let q;
  if (t > 0) { const s = Math.sqrt(t + 1) * 2; q = [(y[2] - z[1]) / s, (z[0] - x[2]) / s, (x[1] - y[0]) / s, s / 4]; }
  else if (m00 > m11 && m00 > m22) { const s = Math.sqrt(1 + m00 - m11 - m22) * 2; q = [s / 4, (y[0] + x[1]) / s, (z[0] + x[2]) / s, (y[2] - z[1]) / s]; }
  else if (m11 > m22) { const s = Math.sqrt(1 + m11 - m00 - m22) * 2; q = [(y[0] + x[1]) / s, s / 4, (z[1] + y[2]) / s, (z[0] - x[2]) / s]; }
  else { const s = Math.sqrt(1 + m22 - m00 - m11) * 2; q = [(z[0] + x[2]) / s, (z[1] + y[2]) / s, s / 4, (x[1] - y[0]) / s]; }
  return q;
}
const AXES = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1], '-x': [-1, 0, 0], '-y': [0, -1, 0], '-z': [0, 0, -1] };
export const facingVec = (f) => (typeof f === 'string' ? AXES[f] : f);
function normalize(v) { const l = Math.hypot(...v) || 1; return v.map((c) => c / l); }
function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
