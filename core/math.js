// Small vector / quaternion helpers. Plain arrays [x,y,z] so docs stay JSON-friendly.
export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scale = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
// Math.hypot for 2 and 3 numbers, bit for bit what V8 returns (its src/builtins/math.tq) but several times faster:
// the built-in call dominated the field and bake loops. Not sqrt(a*a+b*b+c*c), which rounds differently and would
// change saved models. Zero, NaN and infinity go to the built-in. Checked by test.mjs --only=hypot.
export function hyp2(a, b) {
  a = Math.abs(a); b = Math.abs(b);
  const m = a > b ? a : b;
  if (!(m > 0 && m < Infinity && a === a && b === b)) return Math.hypot(a, b);
  const x = a / m, y = b / m;
  return Math.sqrt(x * x + y * y) * m;
}
export function hyp3(a, b, c) {
  a = Math.abs(a); b = Math.abs(b); c = Math.abs(c);
  let m = a > b ? a : b; if (c > m) m = c;
  if (!(m > 0 && m < Infinity && a === a && b === b && c === c)) return Math.hypot(a, b, c);
  const x = a / m, y = b / m, z = c / m, p = x * x, q = y * y;
  return Math.sqrt(p + q + (z * z - (p + q - p - q))) * m; // (p + q - p - q: the rounding error of p + q, not zero)
}
export const len = (a) => hyp3(a[0], a[1], a[2]);
export const dist = (a, b) => hyp3(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
export const norm = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
export const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
export const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
export const DEG = Math.PI / 180;
export const r4 = (x) => Math.round(x * 1e4) / 1e4;
export const rv = (v) => v.map(r4);

// Quaternion [x,y,z,w] from XYZ euler degrees (intrinsic X then Y then Z, same as three.js 'XYZ').
export function quatFromEuler(deg) {
  const [x, y, z] = (deg || [0, 0, 0]).map((d) => d * DEG * 0.5);
  const c1 = Math.cos(x), c2 = Math.cos(y), c3 = Math.cos(z);
  const s1 = Math.sin(x), s2 = Math.sin(y), s3 = Math.sin(z);
  return [
    s1 * c2 * c3 + c1 * s2 * s3,
    c1 * s2 * c3 - s1 * c2 * s3,
    c1 * c2 * s3 + s1 * s2 * c3,
    c1 * c2 * c3 - s1 * s2 * s3,
  ];
}
// Which way a flat ring faces (it lies in XZ, facing +Y) after a rotation in degrees, and the rotation that makes it face a
// direction. A turn about y alone, or after one about x, only spins the ring in its own plane.
export const ringFacing = (rotation) => quatRotate(quatFromEuler(rotation || [0, 0, 0]), [0, 1, 0]);
export function ringRotation(dir) {
  const n = norm(dir), z = Math.asin(clamp(-n[0], -1, 1));
  return [Math.cos(z) < 1e-6 ? 0 : Math.atan2(n[2], n[1]) / DEG, 0, z / DEG].map((v) => r4(v) + 0);
}
export function quatMul(a, b) {
  return [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
  ];
}
export function quatAxisAngle(axis, rad) {
  const a = norm(axis), s = Math.sin(rad / 2);
  return [a[0] * s, a[1] * s, a[2] * s, Math.cos(rad / 2)];
}
export function quatRotate(q, v) {
  const [qx, qy, qz, qw] = q;
  const ix = qw * v[0] + qy * v[2] - qz * v[1];
  const iy = qw * v[1] + qz * v[0] - qx * v[2];
  const iz = qw * v[2] + qx * v[1] - qy * v[0];
  const iw = -qx * v[0] - qy * v[1] - qz * v[2];
  return [
    ix * qw + iw * -qx + iy * -qz - iz * -qy,
    iy * qw + iw * -qy + iz * -qx - ix * -qz,
    iz * qw + iw * -qz + ix * -qy - iy * -qx,
  ];
}
export const quatInv = (q) => [-q[0], -q[1], -q[2], q[3]];
export function slerp(a, b, t) {
  let [bx, by, bz, bw] = b;
  let c = a[0] * bx + a[1] * by + a[2] * bz + a[3] * bw;
  if (c < 0) { c = -c; bx = -bx; by = -by; bz = -bz; bw = -bw; }
  if (c > 0.9995) {
    const r = [a[0] + (bx - a[0]) * t, a[1] + (by - a[1]) * t, a[2] + (bz - a[2]) * t, a[3] + (bw - a[3]) * t];
    const l = Math.hypot(...r); return r.map((x) => x / l);
  }
  const th = Math.acos(c), s = Math.sin(th);
  const k0 = Math.sin((1 - t) * th) / s, k1 = Math.sin(t * th) / s;
  return [a[0] * k0 + bx * k1, a[1] * k0 + by * k1, a[2] * k0 + bz * k1, a[3] * k0 + bw * k1];
}

// Closest point on segment ab to p, returns [t, point].
export function segClosest(p, a, b) {
  const ab = sub(b, a), l2 = dot(ab, ab) || 1e-12;
  const t = clamp(dot(sub(p, a), ab) / l2, 0, 1);
  return [t, add(a, scale(ab, t))];
}

// Any unit vector perpendicular to v, plus a second one (frame).
export function perpFrame(v) {
  const d = norm(v);
  const ref = Math.abs(d[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const u = norm(cross(d, ref));
  const w = cross(d, u);
  return [u, w];
}

// "upperArm.L" <-> "upperArm.R"; also "_L"/"_R" and "Left"/"Right". A side tag may sit mid-name before "_"
// ("legF_hip.L_drum" <-> "legF_hip.R_drum").
// ONE side marker is swapped, the first kind found (.L/.R, then _L/_R, then Left/Right): 'wheel_R.L' is the left
// copy of the right wheel and mirrors to 'wheel_R.R', not 'wheel_L.R' (swapping both put its partner on the same side).
export function mirrorName(n) {
  if (typeof n !== 'string') return n;
  if (/\.[LR](?=$|\.|@|_)/.test(n)) return n.replace(/\.L(?=$|\.|@|_)/, '.\u0001').replace(/\.R(?=$|\.|@|_)/, '.L').replace('.\u0001', '.R');
  if (/_[LR](?=$|\.|@|_)/.test(n)) return n.replace(/_L(?=$|\.|@|_)/, '_\u0001').replace(/_R(?=$|\.|@|_)/, '_L').replace('_\u0001', '_R');
  return n.replace(/Left/, '\u0002').replace(/Right/, 'Left').replace('\u0002', 'Right');
}
export const mirrorPoint = (p) => [-p[0], p[1], p[2]];

// Levenshtein for "did you mean" hints.
export function closestName(name, names) {
  let best = null, bd = Infinity;
  for (const n of names) {
    const d = lev(String(name).toLowerCase(), n.toLowerCase());
    if (d < bd) { bd = d; best = n; }
  }
  return bd <= Math.max(2, String(name).length / 3) ? best : null;
}
function lev(a, b) {
  const m = a.length, n = b.length, d = Array.from({ length: m + 1 }, (_, i) => [i]);
  for (let j = 1; j <= n; j++) d[0][j] = j;
  for (let i = 1; i <= m; i++) for (let j = 1; j <= n; j++)
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[m][n];
}
