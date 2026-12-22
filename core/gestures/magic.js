// magic: things that float and turn without being pushed - hovering beings, orbiting shards and moons, slow spins.
//   hover  - the whole model floats above the ground and bobs (a foot up by default)
//   orbit  - small pieces (crystals, stones, orbs, cubes) circle a point, each turning as it goes; it MAKES them
//   spin   - one bone turns round and round (a crystal, a fan, a planet)
// Also exports crystalPoints(): the hull points of a faceted crystal (used by add_solid {kind:'crystal'}).
import { add, sub, scale, norm, cross, len, dot, quatAxisAngle, quatRotate, DEG } from '../math.js';

// a double-terminated crystal: a ring prism with a pointed tip at each end (or one flat end), along `axis`
export function crystalPoints(center, { length = 0.3, radius = 0.06, sides = 6, tip = 0.28, axis = [0, 1, 0], twist = 0, flatBase = false } = {}) {
  const a = norm(axis), ref = Math.abs(a[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
  const u = norm(cross(a, ref)), v = cross(a, u), half = length / 2, ring = half - length * tip, n = Math.max(3, Math.round(sides));
  const pts = [];
  for (const h of [-ring, ring]) for (let i = 0; i < n; i++) {
    const t = (i / n) * 2 * Math.PI + twist, r = radius * (h > 0 ? 1 : 0.92);
    pts.push(add(center, add(scale(a, h), add(scale(u, Math.cos(t) * r), scale(v, Math.sin(t) * r)))));
  }
  pts.push(add(center, scale(a, half)));
  if (!flatBase) pts.push(add(center, scale(a, -half)));
  return pts.map((p) => p.map((x) => Math.round(x * 1e5) / 1e5));
}

// a full turn as chained thirds (one beat cannot say 360: it equals 0), `turns` of them over [t0, t1]
function turnBeats(bone, axis, t0, t1, turns = 1) {
  const out = [], steps = Math.max(3, Math.round(Math.abs(turns) * 3)), sgn = Math.sign(turns) || 1;
  for (let k = 1; k <= steps; k++) {
    const deg = sgn * (k % 3 === 0 ? 360 : (k % 3) * 120), r = axis === 'x' ? [deg, 0, 0] : axis === 'z' ? [0, 0, deg] : [0, deg, 0];
    out.push({ bone, rotate: r, at: [t0 + ((t1 - t0) * (k - 1)) / steps, t0 + ((t1 - t0) * k) / steps], ease: 'linear' });
  }
  return out;
}
const rootOf = (ctx) => ctx.find('root', 'hips', 'body', 'base') || ctx.state.bones.find((b) => !b.parent && !b.fx && !b.control)?.name || null;
// hop planted: the legs that stand on the floor (thigh -> shin chains whose end is near the ground, with the foot or
// paw under it), and the bend that keeps each end where it is while the root drops by h: two-bone IK in the leg's
// side plane (y up, z forward), rotations about X as beats, the foot turned back so it stays flat
function standingLegs(ctx) {
  const out = [], floor = ctx.floor, size = ctx.size;
  for (const [th, sh] of [['upperLeg.L', 'lowerLeg.L'], ['upperLeg.R', 'lowerLeg.R'], ['upperArm.L', 'lowerArm.L'], ['upperArm.R', 'lowerArm.R']]) {
    if (!ctx.has(th) || ctx.bone(sh)?.parent !== th) continue;
    const H = ctx.head(th), K = ctx.tail(th), A = ctx.tail(sh);
    if (A[1] - floor > size * 0.2 || K[1] >= H[1] || A[1] >= K[1]) continue; // an arm that hangs, a leg folded up
    const ft = ctx.children(sh).find((c) => /foot|hand|paw|hoof/i.test(c)) || null;
    out.push({ th, sh, ft, H, K, A });
  }
  return out;
}
function legBend(L, h) {
  const P = (p) => [p[1], p[2]]; // (y, z)
  const H = P(L.H), K = P(L.K), A = P(L.A), a = Math.hypot(K[0] - H[0], K[1] - H[1]), b = Math.hypot(A[0] - K[0], A[1] - K[1]);
  const d0 = [A[0] - H[0], A[1] - H[1]], d1 = [d0[0] + h, d0[1]], D = Math.max(Math.abs(a - b) + 1e-4, Math.min(a + b - 1e-4, Math.hypot(...d1)));
  const side = Math.sign((K[0] - H[0]) * d0[1] - (K[1] - H[1]) * d0[0]) || 1; // which way the knee points
  const inner = Math.acos(Math.max(-1, Math.min(1, (a * a + D * D - b * b) / (2 * a * D))));
  const base = Math.atan2(d1[1], d1[0]), t1 = base - side * inner; // (y, z) angle of the new thigh
  const K1 = [Math.cos(t1) * a, Math.sin(t1) * a], s1 = Math.atan2(d1[1] - K1[1], d1[0] - K1[0]);
  const t0 = Math.atan2(K[1] - H[1], K[0] - H[0]), s0 = Math.atan2(A[1] - K[1], A[0] - K[0]);
  const wrap = (x) => Math.atan2(Math.sin(x), Math.cos(x)), dt = wrap(t1 - t0), ds = wrap(s1 - s0);
  // (a turn about +X by phi turns atan2(z, y) by phi; a child's turn is on top of its parent's)
  return { th: [dt / DEG, 0, 0], sh: [(ds - dt) / DEG, 0, 0], ft: [-ds / DEG, 0, 0] };
}
function bendBeats(legs, h, at, ease) {
  const out = [];
  for (const L of legs) { const r = legBend(L, h); out.push({ bone: L.th, rotate: r.th, at, ease }, { bone: L.sh, rotate: r.sh, at, ease }); if (L.ft) out.push({ bone: L.ft, rotate: r.ft, at, ease }); }
  return out;
}
// the bend follows the root's eased drop h0 -> h1 over [a, b] in short linear steps (the angles are not linear in h)
function bendTrack(legs, h0, h1, [a, b], ease, steps = 5) {
  const out = [], E = ease === 'out' ? (u) => 1 - (1 - u) * (1 - u) : (u) => u * u * (3 - 2 * u); // (core/beats.js EASES out / smooth; importing it here is a module cycle)
  for (let k = 1; k <= steps; k++) out.push(...bendBeats(legs, h0 + (h1 - h0) * E(k / steps), [a + ((b - a) * (k - 1)) / steps, a + ((b - a) * k) / steps], 'linear'));
  return out;
}
const centerOf = (ctx) => ctx.find('chest', 'body', 'torso', 'core', 'spine', 'hips', 'root') || ctx.state.bones.find((b) => !b.fx && !b.control)?.name;

export default {
  hover: {
    summary: 'The whole model floats above the ground and bobs gently, tilting a little as it drifts (a hovering spirit, a crystal being, a drone at rest). A foot up by default.',
    params: {
      height: { type: 'number', default: 0.3, min: 0, desc: 'How far above the ground it floats, metres (0.3 = about a foot).' },
      bob: { type: 'number', desc: 'Up-and-down drift, metres (default: 2.5% of the model height).' },
      period: { type: 'number', default: 2.4, min: 0.3, desc: 'Seconds per bob.' },
      tilt: { type: 'number', default: 3, desc: 'Degrees it sways as it bobs.' },
      root: { type: 'string', desc: 'The bone that carries the whole model (default: root / hips / body, or the top bone).' },
    },
    duration: (p) => p.period * 2,
    example: { op: 'gesture', kind: 'hover', height: 0.3 },
    build(ctx, p) {
      const root = p.root ? ctx.need(`root bone '${p.root}'`, p.root, { param: 'root' }) : rootOf(ctx);
      if (!root) throw new Error(`gesture hover: needs a bone that carries the whole model; this rig has none (add_bone first, or name it with root)`);
      const { period } = ctx.cycles(p.period), bob = ctx.A(p.bob ?? Math.max(0.01, ctx.size * 0.025)), tilt = ctx.A(p.tilt);
      ctx.note(`'${root}' floats ${p.height} m up and bobs ${bob.toFixed(3)} m every ${period.toFixed(2)} s`);
      return ctx.beats([
        { bone: root, at: 0, move: [0, p.height, 0], note: 'lifted off the ground' },
        { bone: root, at: [0, ctx.D], wiggle: { move: [0, bob, 0], hz: 1 / period, periodic: true } },
        { bone: root, at: [0, ctx.D], wiggle: { rotate: [tilt, 0, tilt * 0.7], hz: 1 / period / 2, periodic: true, phase: 60 } },
      ]);
    },
  },

  orbit: {
    summary: 'Small pieces circle round the model (or a point), each turning as it goes: shards round a crystal being, stones round a wizard, moons round a planet. It MAKES the pieces (crystal, orb, cube or rock).',
    params: {
      around: { type: 'point', desc: 'What they circle: a bone or point (default: the chest / body / middle of the model).' },
      count: { type: 'number', default: 5, min: 1, max: 24, desc: 'How many pieces.' },
      radius: { type: 'number', desc: 'Orbit radius, metres (default: 45% of the model height).' },
      shape: { type: 'enum', enum: ['crystal', 'orb', 'cube', 'rock'], default: 'crystal', desc: 'What the pieces look like.' },
      size: { type: 'number', desc: 'Piece size, metres (default: 5% of the model height).' },
      color: { type: 'color', default: '#8fe9ff', desc: 'Piece colour.' },
      material: { type: 'string', default: 'gloss', desc: 'Piece surface preset (gloss, glow, metal, stone...).' },
      glow: { type: 'number', default: 0, min: 0, desc: 'Above 0 the pieces glow in their own colour.' },
      period: { type: 'number', default: 4, min: 0.5, desc: 'Seconds per lap.' },
      spin: { type: 'number', default: 2, desc: 'Turns each piece makes about itself per lap.' },
      tilt: { type: 'number', default: 12, desc: 'Degrees the orbit is tilted from flat.' },
      bob: { type: 'number', desc: 'Up-and-down wobble of each piece, metres (default: 8% of the radius).' },
    },
    duration: (p) => p.period,
    example: { op: 'gesture', kind: 'orbit', count: 5, shape: 'crystal' },
    build(ctx, p) {
      const cb = p.around == null ? centerOf(ctx) : ctx.refBone(p.around);
      if (!cb && p.around == null) throw new Error('gesture orbit: needs at least one bone to circle (add_bone first, or give around as [x,y,z])');
      const C = p.around == null ? ctx.point(`${cb}.mid`) : Array.isArray(p.around) ? [...p.around] : ctx.point(p.around);
      const R = ctx.A(p.radius ?? Math.max(0.1, ctx.size * 0.45)), S = p.size ?? Math.max(0.015, ctx.size * 0.05), n = Math.round(p.count);
      const { n: laps } = ctx.cycles(p.period), lap = ctx.D / laps, bob = ctx.A(p.bob ?? R * 0.08);
      const pivot = ctx.fxBone('orbit_pivot', { parent: cb || null, at: C, dir: [0, 1, 0], length: Math.max(0.02, S) });
      const tq = quatAxisAngle([1, 0, 0], p.tilt * DEG);
      const beats = [];
      for (let i = 0; i < n; i++) {
        const a = (i / n) * 2 * Math.PI + ctx.rand(`a${i}`) * 0.25, h = ctx.rand(`h${i}`) * R * 0.12;
        const pos = add(C, quatRotate(tq, [Math.cos(a) * R, h, Math.sin(a) * R]));
        const sat = ctx.fxBone(`orbit_${p.shape}`, { parent: pivot, at: pos, dir: [0, 1, 0], length: S });
        const look = { color: p.color, material: p.material, ...(p.glow > 0 ? { emissive: 'self', glow: p.glow } : {}) };
        const axis = norm([ctx.rand(`x${i}`) * 0.35, 1, ctx.rand(`z${i}`) * 0.35]);
        if (p.shape === 'orb') ctx.part(sat, { kind: 'sphere', center: pos, radius: S * 0.6, ...look });
        else if (p.shape === 'cube') ctx.part(sat, { kind: 'box', center: pos, size: [S, S, S], ...look });
        else if (p.shape === 'rock') ctx.part(sat, { kind: 'hull', points: Array.from({ length: 9 }, (_, k) => add(pos, scale(norm([ctx.rand(`r${i}${k}a`), ctx.rand(`r${i}${k}b`), ctx.rand(`r${i}${k}c`)]), S * (0.45 + 0.2 * Math.abs(ctx.rand(`r${i}${k}d`)))))), ...look });
        else ctx.part(sat, { kind: 'hull', points: crystalPoints(pos, { length: S * 2.2 * (1 + ctx.rand(`l${i}`) * 0.25), radius: S * 0.45, axis, twist: ctx.rand(`t${i}`) }), ...look });
        // each piece turns about itself and wobbles up and down, out of step with the others
        for (let L = 0; L < laps; L++) beats.push(...turnBeats(sat, 'y', L * lap, (L + 1) * lap, p.spin * (i % 2 ? -1 : 1)));
        beats.push({ bone: sat, at: [0, ctx.D], wiggle: { move: [0, bob, 0], hz: laps / ctx.D * Math.max(1, Math.round(p.spin)), periodic: true, phase: (i / n) * 360 } });
      }
      for (let L = 0; L < laps; L++) beats.push(...turnBeats(pivot, 'y', L * lap, (L + 1) * lap, 1));
      ctx.note(`${n} ${p.shape}s circle ${cb ? `'${cb}'` : 'the point'} at ${R.toFixed(2)} m, one lap every ${lap.toFixed(2)} s`);
      return ctx.beats(beats);
    },
  },

  hop: {
    summary: 'The whole creature hops: crouches, springs up, tucks its legs, lands with a little squash, again and again (a frog, a rabbit, a kangaroo, a hopping cactus). For a squishy blob use squash_hop.',
    params: {
      height: { type: 'number', desc: 'How high each hop goes, metres (default: 25% of the model height).' },
      period: { type: 'number', default: 0.8, min: 0.25, desc: 'Seconds per hop.' },
      root: { type: 'string', desc: 'The bone that carries the whole model (default: root / hips / body).' },
      planted: { type: 'bool', desc: 'The legs bend while the root dips for the crouch and the landing, so the feet stay on the floor (without it they sink below it by the dip). Written for you on new ops.' },
    },
    duration: (p) => p.period * 2,
    example: { op: 'gesture', kind: 'hop' },
    build(ctx, p) {
      const root = p.root ? ctx.need(`root bone '${p.root}'`, p.root, { param: 'root' }) : rootOf(ctx);
      if (!root) throw new Error('gesture hop: needs a bone that carries the whole model; name it with root');
      const { n, period: P } = ctx.cycles(p.period), H = ctx.A(p.height ?? Math.max(0.05, ctx.size * 0.25)), dip = ctx.size * 0.04 * p.amount;
      // legs that tuck in the air, when the rig has them (thighs forward, shins back)
      const thighs = ['upperLeg.L', 'upperLeg.R'].filter(ctx.has), shins = ['lowerLeg.L', 'lowerLeg.R'].filter(ctx.has);
      const beats = [], legs = p.planted ? standingLegs(ctx) : [];
      for (let i = 0; i < n; i++) {
        const t = (x) => i * P + x * P;
        // planted: knees bend into the crouch (the feet and front legs straighten for the push-off, the hind legs go on
        // into the tuck), then reach down and bend again to take the landing, so the feet sit on the floor whenever the
        // root is below its rest height
        if (legs.length) {
          const tuck = new Set([...thighs, ...shins]);
          beats.push(...bendTrack(legs, 0, dip, [t(0), t(0.2)], 'out'));
          for (const L of legs) for (const b of [L.th, L.sh, L.ft]) if (b && !tuck.has(b)) beats.push({ bone: b, at: [t(0.2), t(0.3)], back: true });
          beats.push(...bendBeats(legs, dip * 0.6, [t(0.6), t(0.8)], 'in'));
          beats.push(...bendTrack(legs, dip * 0.6, 0, [t(0.8), t(1)], 'smooth'));
        }
        beats.push(
          { bone: root, at: [t(0), t(0.2)], move: [0, -dip, 0], ease: 'out', ...(i ? {} : { note: 'crouch' }) },
          { bone: root, at: [t(0.2), t(0.5)], move: [0, H, 0], ease: 'out', ...(i ? {} : { note: 'spring up' }) },
          { bone: root, at: [t(0.5), t(0.8)], move: [0, -dip * 0.6, 0], ease: 'in', ...(i ? {} : { note: 'fall and land' }) },
          { bone: root, at: [t(0.8), t(1)], move: [0, 0, 0], ease: 'smooth' },
        );
        for (const b of thighs) beats.push({ bone: b, at: [t(0.25), t(0.45)], rotate: [-ctx.A(30), 0, 0], ease: 'out' }, ...(legs.length ? [] : [{ bone: b, at: [t(0.6), t(0.85)], back: true }]));
        for (const b of shins) beats.push({ bone: b, at: [t(0.25), t(0.45)], rotate: [ctx.A(45), 0, 0], ease: 'out' }, ...(legs.length ? [] : [{ bone: b, at: [t(0.6), t(0.85)], back: true }]));
      }
      ctx.note(`'${root}' hops ${H.toFixed(2)} m, ${n} hop${n > 1 ? 's' : ''} per loop`);
      return ctx.beats(beats);
    },
  },

  spin: {
    summary: 'One bone turns round and round about its own axis (a spinning crystal, a fan, a planet, a top).',
    params: {
      bone: { type: 'string', desc: 'The bone that spins (its parts and children turn with it). Default: the root bone, so the whole model turns.' },
      axis: { type: 'enum', enum: ['x', 'y', 'z'], default: 'y', desc: 'Turning axis (y = upright, like a top).' },
      period: { type: 'number', default: 3, min: 0.2, desc: 'Seconds per turn.' },
      reverse: { type: 'bool', default: false, desc: 'Turn the other way.' },
    },
    duration: (p) => p.period,
    example: { op: 'gesture', kind: 'spin', bone: 'crystal', period: 3 },
    build(ctx, p) {
      let b;
      if (p.bone != null) b = ctx.need(`bone '${p.bone}'`, p.bone, { param: 'bone' });
      else {
        // the root that carries the most of the model (its own descendants counted), so the whole thing turns
        const real = ctx.state.bones.filter((x) => !x.fx && !x.control), kids = (n) => real.filter((x) => x.parent === n).reduce((a, x) => a + 1 + kids(x.name), 0);
        const roots = real.filter((x) => !x.parent || !real.some((y) => y.name === x.parent));
        if (!roots.length) throw new Error('gesture spin: needs a bone to turn (add_bone first, or give bone)');
        b = roots.sort((x, y) => kids(y.name) - kids(x.name))[0].name;
        ctx.note(`spin: bone ${b} (the root: the whole model turns; give bone to spin one part)`);
      }
      const { n } = ctx.cycles(p.period), per = ctx.D / n, beats = [];
      for (let L = 0; L < n; L++) beats.push(...turnBeats(b, p.axis, L * per, (L + 1) * per, p.reverse ? -1 : 1));
      return ctx.beats(beats);
    },
  },
};
