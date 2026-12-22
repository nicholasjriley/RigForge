// Gearfall kissing-mode lips, the Hauler's (scifi/kit_hauler.gen.mjs) made reusable for kit_rover, kit_strider and
// gf_salvo. Bone `lips` (free: the game may move it anywhere) carries two hinged halves, lips.L / lips.R, each an upper
// and a lower lip plus half of a dark mouth line. At bind the halves are folded up (both point +Y, overlapping) into a
// bud about 0.5*s m tall and 0.34*s m wide that sits on and above `at`, so it can be stowed inside the body; spread
// (hinge = LIPS_OPEN, pose `lips_open`) they are ~1.0*s m wide lips facing +Z, centred on `at` (+ the pucker offset).
// The caller needs the doc built with palette.lips set (e.g. palette: { ...FACTION.colors, lips: '#d0102e' }).
import { SIDES, add } from '../kit/index.mjs';

export const LIPS_OPEN = 90;

// fold: 'up' (default) as above; 'back' (added for the tank's gun) folds each half back instead, so the bud lies along
// -Z behind `at`: about 0.5*s m long, 0.36*s m tall and 0.24*s m wide, which fits down a barrel.
export function kissLips(K, { parent, at, s = 1, fold = 'up' }) {
  K.materials([['lips', 'gloss', { rough: 0.16, metal: 0 }]]);
  K.bone('lips', parent, at, add(at, [0, 0, 0.2 * s]));
  for (const [side, sg] of SIDES) {
    K.bone(`lips.${side}`, 'lips', at, add(at, [0, 0.25 * s, 0]));
    K.hinge(`lips.${side}`, fold === 'back' ? (sg > 0 ? '-y' : 'y') : (sg > 0 ? '-z' : 'z'), 0, LIPS_OPEN);
  }
  K.O('add_pose', { name: 'lips_open', joints: { 'lips.L': LIPS_OPEN, 'lips.R': LIPS_OPEN } });
  // [lateral distance from the centre, y, z] in the lips' own frame, authored spread (pose lips_open); the Hauler's at s = 1
  const upper = [[0.01, 0.105, 0.07], [0.09, 0.15, 0.06], [0.22, 0.12, 0.045], [0.36, 0.07, 0.02], [0.47, 0.03, -0.03],
    [0.01, 0.03, 0.085], [0.15, 0.03, 0.075], [0.32, 0.03, 0.045], [0.01, 0.1, -0.05], [0.2, 0.1, -0.06], [0.35, 0.05, -0.05], [0.01, 0.015, -0.03], [0.3, 0.015, -0.04]];
  const lower = [[0.01, -0.03, 0.085], [0.15, -0.03, 0.075], [0.32, -0.03, 0.045], [0.46, -0.03, -0.03], [0.01, -0.09, 0.1], [0.15, -0.085, 0.09], [0.3, -0.06, 0.06],
    [0.01, -0.165, 0.05], [0.15, -0.15, 0.04], [0.3, -0.1, 0.02], [0.01, -0.13, -0.05], [0.2, -0.1, -0.06], [0.01, -0.02, -0.04], [0.3, -0.03, -0.05]];
  const mouth = [[0.01, 0.012, 0.07], [0.3, 0.012, 0.045], [0.44, 0.005, -0.02], [0.01, -0.012, 0.07], [0.3, -0.012, 0.045], [0.44, -0.005, -0.02], [0.01, 0.012, -0.03], [0.01, -0.012, -0.03], [0.3, 0, -0.03]];
  const pt = (sg, [u, y, z]) => add(at, [sg * u * s, y * s, z * s]);
  for (const [side, sg] of SIDES) {
    for (const [part, pts] of [['upper', upper], ['lower', lower]]) K.hull(`lips_${part}.${side}`, `lips.${side}`, pts.map((p) => pt(sg, p)), 'lips', { radius: +(0.022 * s).toFixed(4), pose: 'lips_open' });
    // the mouth line: a dark strip set back between the lips, so they read as two lips from far off
    K.hull(`lips_mouth.${side}`, `lips.${side}`, mouth.map((p) => pt(sg, p)), 'graphite', { pose: 'lips_open' });
  }
  K.allow('lips_*.L', 'lips_*.R', 'lip halves fold over each other when stowed and meet at the centre when spread');
  return { bone: 'lips', halves: ['lips.L', 'lips.R'], open: LIPS_OPEN };
}

// The five kissing clips' lips/door keys, shaped like the Hauler's. door = {bone, open}; UP = rise out of the body,
// out = [dx, dy, dz] the full-pucker offset of `lips` (parent frame). extra = {clipName: {keys, moves, root, ik}} merged in
// (swoon / victory body moves). pucker, smooch and unpucker move only the lips and the door.
// Optional (added for the tier-2 units): rise = the bud's exit offset when it leaves the body some other way than
// straight up (default [0, UP, 0]); disable = constraint names switched off in every kissing clip (a tank's gun aim).
export function kissClips(K, { door, UP, out, peck = [0, 0.02, 0.35], extra = {}, ik, rise, disable }) {
  const D = door.bone, OPEN = door.open, O = LIPS_OPEN, halves = (k) => ({ 'lips.L': k, 'lips.R': k });
  const up = rise || [0, UP, 0], pk = add(out, peck);
  const clip = (name, duration, keys, moves, fps) => {
    const x = extra[name] || {};
    K.O('add_clip', { name, duration, loop: false, ...(fps ? { fps } : {}), interp: 'smooth', ...(ik != null ? { ik } : {}), ...(x.ik != null ? { ik: x.ik } : {}),
      keys: { ...keys, ...(x.keys || {}) }, moves: { ...moves, ...(x.moves || {}) }, ...(x.root ? { root: x.root } : {}), ...(disable ? { disable } : {}) });
  };
  clip('pucker', 0.4, { [D]: [[0, 0], [0.14, OPEN], [0.4, OPEN]], ...halves([[0, 0], [0.2, 0], [0.31, O], [0.4, O]]) },
    { lips: [[0, [0, 0, 0]], [0.06, [0, 0, 0]], [0.21, up], [0.27, up], [0.4, out]] }, 60);
  clip('smooch', 0.35, { [D]: [[0, OPEN], [0.35, OPEN]], ...halves([[0, O], [0.14, O - 12], [0.35, O]]) },
    { lips: [[0, out], [0.14, pk], [0.35, out]] }, 60);
  clip('swoon', 1.5, { [D]: [[0, OPEN], [0.2, OPEN * 0.62], [0.35, OPEN], [0.5, OPEN * 0.58], [0.65, OPEN], [0.8, OPEN * 0.7], [0.95, OPEN], [1.5, OPEN]],
    lips: [[0, [0, 0, 0]], [0.5, [0, 0, 8]], [1.0, [0, 0, -6]], [1.5, [0, 0, 0]]], ...halves([[0, O], [0.4, O - 8], [0.8, O], [1.1, O - 6], [1.5, O]]) },
    { lips: [[0, out], [0.4, add(out, [0, -0.08, 0.02])], [1.0, add(out, [0, -0.05, 0])], [1.5, out]] });
  clip('victory', 2, { [D]: [[0, OPEN], [0.5, OPEN * 0.7], [0.7, OPEN], [0.9, OPEN * 0.7], [1.1, OPEN], [2, OPEN]], ...halves([[0, O], [0.6, O - 10], [0.8, O], [1.2, O - 10], [1.4, O], [2, O]]) },
    { lips: [[0, out], [0.6, add(out, [0, 0.05, 0.15])], [0.8, out], [1.2, add(out, [0, 0.05, 0.15])], [1.4, out], [2, out]] });
  // unpucker: pucker in reverse (pull back, fold, sink into the body, shut the door), back to the bind pose
  clip('unpucker', 0.5, { [D]: [[0, OPEN], [0.36, OPEN], [0.5, 0]], ...halves([[0, O], [0.1, O], [0.24, 0], [0.5, 0]]) },
    { lips: [[0, out], [0.12, up], [0.2, up], [0.36, [0, 0, 0]], [0.5, [0, 0, 0]]] }, 60);
}

// the audit chains every kissing unit adds
export const KISS_CHAINS = [['idle', 'pucker'], ['pucker', 'smooch'], ['smooch', 'smooch'], ['pucker', 'swoon'], ['smooch', 'swoon'], ['pucker', 'victory'], ['smooch', 'victory'], ['swoon', 'unpucker'], ['victory', 'unpucker'], ['unpucker', 'idle']];
