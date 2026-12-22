// Parts of scifi_vtol that are meant to sit inside each other: pins in bearings, ram eyes against their lugs, link ends on
// their pins. verify subtracts nothing: any overlap between parts on different bones that is not listed here, or is larger
// than `max` cm^3, fails. a and b match part names (either order).
const N = (a, b, max, why) => ({ a, b, max, why });
export const NESTED = [
  N(/^(mg|ng)_(tu|tl)_s/, /^(mg|ng)_(tpin_[ul]|tk)/, 40, 'torque link ends on their pins'),
  N(/^(mg|ng)_(bu|bl)_s/, /^(mg|ng)_(cpin|apin|bk|bu_s|bl_s|clug)/, 90, 'brace links on their pins'),
  N(/^(mg|ng)_tr/, /^(mg|ng)_brg_[ab]/, 60, 'trunnion in its bearing'),
  N(/^hfit/, /^(flap|elevon|slat|rudder)_s/, 200, 'hinge pins and fitting tips inside the nose of the surface they carry'),
  N(/^(mdoor_[ab]_hinge|ndoor_hinge)/, /^(mdoor_[ab]_s|ndoor_s)/, 600, 'door piano hinge along the door edge'),
  N(/^fan_shaft/, /^core\.[LR]$/, 600, 'fan shaft in the centre body'),
];
