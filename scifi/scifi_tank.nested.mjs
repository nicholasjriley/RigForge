// Parts of scifi_tank that are meant to sit inside each other: pins in bearings, piston eyes in their mounts. verify
// subtracts nothing: any overlap between parts on different bones that is not listed here, or is larger than `max` cm^3,
// fails. a and b match part names (either order).
const N = (a, b, max, why) => ({ a, b, max, why });
export const NESTED = [
  N(/^turret_ring$/, /^(hull_race|hull_upper)$/, 28500, 'turret ring seated in its race in the deck'),
  N(/^trunnion\.[LR]$/, /^(trunnion_block\.[LR]|trunnion_cap\.[LR]|turret_body|well_liner\.[LR])$/, 2000, 'trunnion pin in its bearing'),
  N(/^idler_pin\.[LR]$/, /^idler\.[LR]_wi$/, 1350, 'idler spindle in the wheel hub'),
  N(/^arm_\d\.[LR]_pin$/, /^hull_tub$/, 400, 'road-arm torsion pin in the hull'),
  N(/^arm_\d\.[LR]_axle$/, /^wheel_\d\.[LR]_dish_i$/, 380, 'road-arm axle in the wheel hub'),
  N(/^roller_\d\.[LR]_stub$/, /^roller_\d\.[LR]_wi$/, 50, 'return-roller stub axle in its hub'),
  N(/^arm_\d\.[LR]_body$/, /^damper_\d_rod\.[LR]$/, 20, 'damper rod eye in the road arm'),
  N(/^breech_yoke$/, /^recoil_rod\.[LR]$/, 160, 'recoil rod eye in the breech yoke'),
  N(/^buffer_lug\.[LR]$/, /^recoil_cyl\.[LR]$/, 100, 'buffer cylinder eye in its lug'),
  N(/^ram_pin\.[LR]$/, /^elev_ram_rod\.[LR]$/, 105, 'clevis pin through the ram rod eye'),
  N(/^elev_pin\.[LR]$/, /^elev_ram_cyl\.[LR]$/, 135, 'clevis pin through the ram cylinder eye'),
  N(/^mast_ram_arm$/, /^mast_ram_rod$/, 65, 'mast ram rod eye in its arm'),
  N(/^mast_ram_base$/, /^mast_ram_cyl$/, 22, 'mast ram cylinder eye in its base'),
];
