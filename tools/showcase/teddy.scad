// A sitting-up toy teddy bear, written for the Rig Forge deconstruct showcase (original, CC0 by its author).
// Units: mm, Z up, front = -Y (OpenSCAD habit). Export: openscad -o teddy.stl teddy.scad
$fn = 40;
module blob(a, ra, b, rb) hull() { translate(a) sphere(ra); translate(b) sphere(rb); }

// body: a pear, wider at the hips
blob([0, 0, 70], 52, [0, 0, 128], 40);
// head + muzzle
translate([0, 0, 200]) sphere(46);
blob([0, -32, 188], 20, [0, -46, 184], 16);
translate([0, -60, 190]) scale([1.2, 0.8, 0.8]) sphere(8);          // nose
for (s = [-1, 1]) {
  translate([s * 38, 4, 236]) rotate([90, 0, 0]) cylinder(r = 17, h = 14, center = true); // ears
  translate([s * 17, -38, 214]) sphere(6);                             // eyes
  // arms: shoulder -> paw, reaching a little forward
  blob([s * 40, -4, 142], 18, [s * 66, -30, 96], 15);
  // legs: sitting, thigh forward, big flat foot pads
  blob([s * 30, -6, 44], 28, [s * 40, -62, 30], 24);
  translate([s * 42, -82, 30]) rotate([90, 0, 0]) cylinder(r = 23, h = 10, center = true);
}
// tummy patch, slightly raised
translate([0, -44, 84]) scale([1, 0.35, 1.2]) sphere(30);
