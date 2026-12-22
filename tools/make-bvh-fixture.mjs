// Writes tools/fixtures/walk.bvh: a small CMU/Mixamo-style mocap skeleton (T-pose, centimetres, Y up, facing +Z)
// with a 1 s walk (legs + arms swinging, hips travelling forward). Used by npm test to check BVH import + retarget.
//   node tools/make-bvh-fixture.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const J = (name, offset, kids = []) => ({ name, offset, kids });
const leg = (s, x) => J(`${s}UpLeg`, [x, 0, 0], [J(`${s}Leg`, [0, -44, 0], [J(`${s}Foot`, [0, -42, 0], [J(`${s}ToeBase`, [0, -8, 12], [J(`${s}Toe_End`, [0, 0, 6])])])])]);
const arm = (s, x) => J(`${s}Shoulder`, [x * 0.4, 12, 0], [J(`${s}Arm`, [x * 1.2, 0, 0], [J(`${s}ForeArm`, [x * 2.8, 0, 0], [J(`${s}Hand`, [x * 2.6, 0, 0], [J(`${s}HandEnd`, [x * 1.6, 0, 0])])])])]);
const root = J('Hips', [0, 98, 0], [leg('Left', 9), leg('Right', -9), J('Spine', [0, 10, 0], [J('Spine1', [0, 12, 0], [J('Neck', [0, 22, 0], [J('Head', [0, 10, 0], [J('Head_End', [0, 18, 0])])]), arm('Left', 5), arm('Right', -5)])])]);
const order = [];
let out = 'HIERARCHY\n';
const write = (j, depth, isRoot) => {
  const pad = '  '.repeat(depth), end = !j.kids.length;
  if (end) { out += `${pad}End Site\n${pad}{\n${pad}  OFFSET ${j.offset.join(' ')}\n${pad}}\n`; return; }
  out += `${pad}${isRoot ? 'ROOT' : 'JOINT'} ${j.name}\n${pad}{\n${pad}  OFFSET ${j.offset.join(' ')}\n`;
  out += `${pad}  CHANNELS ${isRoot ? '6 Xposition Yposition Zposition ' : '3 '}Zrotation Xrotation Yrotation\n`;
  order.push(j.name);
  for (const k of j.kids) write(k, depth + 1, false);
  out += `${pad}}\n`;
};
write(root, 0, true);
const N = 31, fps = 30;
out += `MOTION\nFrames: ${N}\nFrame Time: ${(1 / fps).toFixed(6)}\n`;
for (let f = 0; f < N; f++) {
  const ph = (2 * Math.PI * f) / (N - 1), S = Math.sin(ph);
  const rot = { LeftUpLeg: [0, -28 * S, 0], RightUpLeg: [0, 28 * S, 0], LeftLeg: [0, 30 * Math.max(0, Math.sin(ph - 1.2)) + 5, 0], RightLeg: [0, 30 * Math.max(0, Math.sin(ph + Math.PI - 1.2)) + 5, 0],
    LeftArm: [-70, 22 * S, 0], RightArm: [70, -22 * S, 0], LeftForeArm: [0, 0, -15], RightForeArm: [0, 0, 15], Spine1: [0, 0, 6 * S], Head: [0, -3, 0] };
  const vals = [0, 98 - 2 * Math.abs(Math.cos(ph)), 60 * (f / (N - 1))];
  for (const n of order) vals.push(...(rot[n] || [0, 0, 0])); // Z X Y order
  out += vals.map((v) => v.toFixed(4)).join(' ') + '\n';
}
const dst = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'walk.bvh');
fs.mkdirSync(path.dirname(dst), { recursive: true });
fs.writeFileSync(dst, out);
console.log(dst, order.length, 'joints', N, 'frames');
