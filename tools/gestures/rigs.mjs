// Starting rigs for gesture tests and demos (op lists). Families add their own specific rigs in their demo files.
export const humanoid = () => [{ op: 'new_skeleton', template: 'humanoid', flesh: true }];
export const humanoidWalk = () => [...humanoid(), { op: 'procedural_clip', kind: 'walk' }];
export const humanoidIdle = () => [...humanoid(), { op: 'procedural_clip', kind: 'idle' }];
export const quadruped = () => [{ op: 'new_skeleton', template: 'quadruped', flesh: true }];
// a post with a tap sticking out (fluids, drips)
export const tap = () => [
  { op: 'add_bone', name: 'post', head: [0, 0, 0], tail: [0, 1.2, 0] },
  { op: 'add_bone', name: 'tap', parent: 'post', head: [0, 1.2, 0], tail: [0.25, 1.15, 0] },
  { op: 'add_solid', name: 'post_s', kind: 'cylinder', from: [0, 0, 0], to: [0, 1.2, 0], radius: 0.04, bone: 'post', color: '#8a8f99', material: 'metal' },
  { op: 'add_solid', name: 'tap_s', kind: 'cylinder', from: [0, 1.2, 0], to: [0.25, 1.15, 0], radius: 0.025, bone: 'tap', color: '#8a8f99', material: 'chrome' },
  { op: 'add_solid', name: 'basin', kind: 'cylinder', from: [0.25, 0, 0], to: [0.25, 0.02, 0], radius: 0.2, bone: 'post', color: '#dddddd' },
];
