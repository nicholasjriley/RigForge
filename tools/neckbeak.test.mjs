// Tests of core/neckbeak.js (bird neck smoothness + beak alignment). `npm test` calls runNeckBeakTests(ok) in the
// kits section; alone: node tools/neckbeak.test.mjs
//  - synthetic necks: a smooth tapered tube passes; the same tube swelling once per bone (the smooth-union bulge the
//    neck blend makes) is a lump; a one-sided swelling is a blob, not a lump; a chain outside the tube is caught
//  - synthetic beaks: a straight bill sunk in a head is centred with no gap; one turned 10 deg reads ~10 deg of yaw;
//    one floating 4 cm off the face is a 4 cm gap
//  - a real bird from the species card (kit/bird.mjs, a 5-bone wader): inspect {what:'neck'} measures every clip
import { pathToFileURL } from 'node:url';
import { neckProfile, neckScore, beakMetrics, NECK_LIMITS } from '../core/neckbeak.js';

// a closed tube along +Y from y0 to y1 (capped), radius r(s, angle)
function tube(y0, y1, r, { rings = 80, seg = 24, x = 0, z = 0 } = {}) {
  const P = [], I = [];
  for (let i = 0; i <= rings; i++) {
    const s = i / rings, y = y0 + (y1 - y0) * s;
    for (let k = 0; k < seg; k++) { const a = (2 * Math.PI * k) / seg, R = r(s, a); P.push(x + R * Math.cos(a), y, z + R * Math.sin(a)); }
  }
  for (let i = 0; i < rings; i++) for (let k = 0; k < seg; k++) {
    const a = i * seg + k, b = i * seg + ((k + 1) % seg), c = a + seg, d = b + seg; I.push(a, c, b, b, c, d);
  }
  const c0 = P.length / 3; P.push(x, y0, z); const c1 = P.length / 3; P.push(x, y1, z);
  for (let k = 0; k < seg; k++) { I.push(c0, k, (k + 1) % seg); I.push(c1, rings * seg + ((k + 1) % seg), rings * seg + k); }
  return { P: new Float32Array(P), I: new Uint32Array(I) };
}
// a closed cone (bill) from base (radius rb) to tip, axis dir
function cone(base, dir, len, rb, seg = 12, rings = 8) {
  const n = Math.hypot(...dir), d = dir.map((v) => v / n), u = Math.abs(d[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const e1 = [d[1] * u[2] - d[2] * u[1], d[2] * u[0] - d[0] * u[2], d[0] * u[1] - d[1] * u[0]], l1 = Math.hypot(...e1); for (let k = 0; k < 3; k++) e1[k] /= l1;
  const e2 = [d[1] * e1[2] - d[2] * e1[1], d[2] * e1[0] - d[0] * e1[2], d[0] * e1[1] - d[1] * e1[0]];
  const P = [], I = [];
  for (let i = 0; i < rings; i++) for (let k = 0; k < seg; k++) { const f = i / rings, a = (2 * Math.PI * k) / seg, r = rb * (1 - f); for (let j = 0; j < 3; j++) P.push(base[j] + d[j] * len * f + r * (Math.cos(a) * e1[j] + Math.sin(a) * e2[j])); }
  const t = P.length / 3; P.push(...base.map((v, j) => v + d[j] * len)); const c = P.length / 3; P.push(...base);
  for (let i = 0; i + 1 < rings; i++) for (let k = 0; k < seg; k++) { const a = i * seg + k, b = i * seg + ((k + 1) % seg); I.push(a, b, a + seg, b, b + seg, a + seg); }
  const L = (rings - 1) * seg;
  for (let k = 0; k < seg; k++) { I.push(L + k, L + ((k + 1) % seg), t); I.push(c, (k + 1) % seg, k); }
  return { P: new Float32Array(P), I: new Uint32Array(I) };
}
// a sphere head
function sphere(c, r, n = 16) {
  const P = [], I = [];
  for (let i = 0; i <= n; i++) for (let k = 0; k < 2 * n; k++) { const th = (Math.PI * i) / n, ph = (Math.PI * k) / n; P.push(c[0] + r * Math.sin(th) * Math.cos(ph), c[1] + r * Math.cos(th), c[2] + r * Math.sin(th) * Math.sin(ph)); }
  for (let i = 0; i < n; i++) for (let k = 0; k < 2 * n; k++) { const a = i * 2 * n + k, b = i * 2 * n + ((k + 1) % (2 * n)), cc = a + 2 * n, d = b + 2 * n; I.push(a, b, cc, b, d, cc); }
  return { P: new Float32Array(P), I: new Uint32Array(I) };
}

export async function runNeckBeakTests(ok, { real = true } = {}) {
  const t0 = Date.now();
  const N = 5, chain = Array.from({ length: N + 1 }, (_, i) => [0, 0.1 + (0.8 * i) / N, 0]); // 5 bones from y 0.1 to 0.9
  const taper = (s) => 0.12 - 0.05 * s;
  const score = (mesh) => neckScore(neckProfile(mesh, chain, { stations: 60, rays: 24 }), { boneLen: 0.8 / N });
  const smooth = score(tube(0, 1, (s) => taper(s)));
  ok(Math.abs(smooth.lump) < 0.02 && Math.abs(smooth.blob) < 0.03 && smooth.outside === 0, `neckbeak: a smooth tapered tube is no lump (lump ${smooth.lump}, blob ${smooth.blob}, outside ${smooth.outside})`);
  // one swelling per bone, centred on each joint (y = 0.1 + 0.16 k): what a big smooth-union blend makes
  const bumpy = score(tube(0, 1, (s) => taper(s) * (1 + 0.14 * Math.cos((2 * Math.PI * (s - 0.1)) / 0.16))));
  ok(Math.abs(bumpy.lump) > NECK_LIMITS.lump, `neckbeak: a neck that swells at every joint is a lump (lump ${bumpy.lump} > ${NECK_LIMITS.lump})`);
  // a swelling on one side only (a wattle): a blob, not a lump
  const side = score(tube(0, 1, (s, a) => taper(s) * (1 + 0.5 * Math.max(0, Math.cos(a)) * Math.exp(-(((s - 0.5) / 0.05) ** 2)))));
  ok(Math.abs(side.blob) > 0.2 && Math.abs(side.blob) > 2 * Math.abs(side.lump), `neckbeak: a one-sided swelling reads as a blob (blob ${side.blob}, lump ${side.lump})`);
  // the chain runs outside the flesh: the tube sits 0.3 m to the side of it
  const off = score(tube(0, 1, (s) => taper(s), { x: 0.3 }));
  ok(off.outside > 10, `neckbeak: a chain outside the neck flesh is counted (${off.outside} stations outside)`);

  // beaks: a head sphere at the origin, radius 0.2, the bird facing +Z; the skull joint behind it
  const head = sphere([0, 0, 0], 0.2), skull = [0, -0.05, -0.15];
  const straight = beakMetrics(cone([0, 0, 0.17], [0, 0, 1], 0.3, 0.05), head, skull);
  ok(Math.abs(straight.yaw) < 1 && straight.lateral < 0.02 && straight.gap === 0 && straight.sunk > 0, `neckbeak: a straight sunk bill: yaw ${straight.yaw}, lateral ${straight.lateral}, gap ${straight.gap}`);
  const a10 = 10 * Math.PI / 180, turned = beakMetrics(cone([0, 0, 0.17], [Math.sin(a10), 0, Math.cos(a10)], 0.3, 0.05), head, skull);
  ok(Math.abs(turned.yaw - 10) < 2.5, `neckbeak: a bill turned 10 deg reads yaw ${turned.yaw}`);
  const floating = beakMetrics(cone([0, 0, 0.24], [0, 0, 1], 0.3, 0.03), head, skull);
  ok(Math.abs(floating.gap - 0.04) < 0.01, `neckbeak: a bill 4 cm off the face reads gap ${floating.gap}`);

  if (real) { // a real long-necked bird through the MCP inspect route
    const { Forge } = await import('../core/forge.js');
    const { inspect } = await import('../core/inspect.js');
    const fg = new Forge('t_neckbird', { ops: [{ op: 'new_skeleton', template: 'bird', species: { name: 't_wader', D: 3.0, kind: 'wader', neck: { bones: 5, blend: 0.35 }, maxTris: 5000 } }] });
    const r = await inspect(fg, { what: 'neck', frames: 3 });
    ok(r.neckBones === 5 && r.billParts.length >= 1 && r.poses.length > 4 && Math.abs(r.bind.neck.lump) < NECK_LIMITS.lump && r.bind.beak.gap === 0 && Math.abs(r.bind.beak.yaw) < NECK_LIMITS.yaw,
      `neckbeak: inspect neck on a 5-bone wader: ${r.poses.length} poses, bind lump ${r.bind?.neck?.lump}, beak yaw ${r.bind?.beak?.yaw}, gap ${r.bind?.beak?.gap}, ${r.ok ? 'PASS' : r.fails.map((f) => f.code).join(' ')}`);
  }
  return Date.now() - t0;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  let fail = 0;
  const ms = await runNeckBeakTests((c, m) => { if (!c) fail++; console.log(c ? 'ok  ' : 'FAIL', m); }, { real: !process.argv.includes('--quick') });
  console.log(fail ? `${fail} failed` : `all ok (${(ms / 1000).toFixed(1)} s)`);
  process.exit(fail ? 1 : 0);
}
