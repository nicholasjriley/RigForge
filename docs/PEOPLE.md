# People: `add_person`

One op makes a whole human: body, face, hands, hair, clothes, shoes, skeleton, skin weights, an idle and a walk, and
face blend shapes. Use it for any person. Goblins, robots, toys and animals on two legs still start from
`new_skeleton {template: 'humanoid'}` or a [base](BASES.md).

![Fourteen people, one op each](people.png)

## Start

Ask your AI for the person you want ("a 60-year-old fisherman in a yellow coat, stylised"), or write the op:

```js
new_model { doc: 'ann', type: 'person' }     // also human, man, woman, boy, girl, child, teenager, old_man, old_woman

{ op: 'add_person', style: 'stylised', age: 60, sex: 'male', weight: 0.3, beard: 'beard', beardColor: 'grey',
  top: 'sweater', over: 'coat', overColor: '#e8b923', bottom: 'trousers', shoes: 'boots', hat: 'beanie', seed: 12 }
```

- It replaces the skeleton, so it goes **first** in a doc.
- To change the person, run it **again** with other params. `edit_shape` does not reach a person.
- What you leave out is picked by `seed` (a number or a word). The same seed is always the same person, so a crowd is one
  doc per seed.

## Styles

| style | triangles | look |
|---|---|---|
| `natural` | 16,000 | real proportions |
| `stylised` (default) | 13,000 | bigger head, eyes and hands, simpler forms, like an animated film |
| `lowpoly` | 1,800 | a crowd figure that still reads as a person |

`tris` sets another budget (500 or more). `shape {head, eyes, hands, feet, legs, relax}` changes the proportions of a style.

## Body and face

| param | values |
|---|---|
| `age` | 1 to 95 years; children get a child's body |
| `sex` | female, male |
| `height` | 0.6 to 2.3 m; left out: natural for the age and body |
| `weight`, `muscle` | -1 to 1 |
| `proportions` | -1 to 1, ordinary to idealised |
| `bust` | -1 to 1, adult female bodies only |
| `ancestry` | european, african, asian, mixed (default), or a mix such as `{african: 0.6, european: 0.4}` |
| `variety` | 0 to 2, how far the seed varies the face |
| `skin` | #rrggbb, or 0 (palest) to 1 (darkest) |
| `eyes`, `lips`, `brows` | #rrggbb; `browWeight` 0.3 to 2.5 |
| `features` | the 153 fine sliders [below](#fine-sliders) |

## Hair and wardrobe

| param | choices | goes with |
|---|---|---|
| `hair` | bald, buzz, short, crop, side_part, quiff, balding, curly, afro, pixie, bob, bangs, long, wavy, ponytail, pigtails, bun, mohawk | `hairColor`, `hairLength`, `hairVolume` |
| `beard` | none, stubble, moustache, goatee, beard, long (age 16 and up) | `beardColor` |
| `top` | none, tee, longsleeve, tank, shirt, polo, sweater, turtleneck, hoodie, blouse | `topColor`, `topTrim`, `sleeve`, `tucked` |
| `bottom` | none, jeans, trousers, wide, leggings, shorts, skirt, long_skirt | `bottomColor`, `legLength`, `belt` |
| `dress` | dress, gown, sundress (in place of top and bottom) | `dressColor`, `legLength` |
| `over` | none, jacket, blazer, vest, coat (worn open) | `overColor`, `overTrim` |
| `shoes` | sneakers, shoes, boots, flats, barefoot | `shoeColor`, `soleColor` |
| `hat` | none, cap, beanie, hard_hat, wide_brim, bucket | `hatColor` |
| `glasses` | none, round, square, thin, shades | `glassesColor` |

`hairColor` is #rrggbb or black, dark, brown, chestnut, auburn, ginger, blond, platinum, grey, white. Clothes are cut from the
body's own surface, so they fit every body and bend with it.

## Expressions, clips and gestures

- **At rest:** `expression: 'smile'`, or a mix such as `{smile: 0.5, browsUp: 0.3}`.
- **Animated:** the same names are blend shapes for `add_clip {morphs}` and `render {morphs}`, and they are in the GLB:
  blink.L, blink.R, jawOpen, smile, frown, browsUp, browsDown, squint, surprised, mouthO, mouthE.
- **Clips:** `idle` and `walk` come with the person and both blink (`clips: false` leaves them out).
- **Gestures** find everything they need: `{op: 'gesture', kind: 'wave'}`, talk, nod, facepalm... ([GESTURES.md](GESTURES.md)).
  `hand_clip`, `template_sockets`, `add_ik` and `add_colliders` work as on any humanoid.
- For levels of detail, build the same person again with a smaller `tris` (12000, 9000, 6800) rather than `add_lods`: the
  skin and clothes are open surfaces, which `add_lods` keeps at full detail (it says so in its notes). A long coat starts
  to tear below about 6,000; the `lowpoly` style is made for less.
- **Bones:** the humanoid names, plus three per finger (`index1.L`...), `eye.L`, `eye.R` and `jaw`.

## Gear

Add solids on the bones, or bring a prop from its own doc into a hand:

```js
{ op: 'add_solid', name: 'badge', kind: 'box', center: [0.08, 1.2, 0.2], size: [0.05, 0.05, 0.02], bone: 'chest', color: '#ffcc33' }
{ op: 'template_sockets' }
{ op: 'include', doc: 'sword', socket: 'grip.R' }
```

## Limits

- One person per model, and a person cannot be `include`d into another model. Export each and place them side by side.
- Clothes bend with the body but do not simulate. Jackets and coats are always worn open.
- Up close, some hairlines and hems are slightly jagged, coats can show a faint seam at the waist, and a collar can
  graze the one it stands in.
- Shape settings (`voxel`, `detail`, faceted style, paint shapes) only affect flesh you add, not the person.
- Under-18s are always clothed, and `bust`, `buttocks-volume` and `stomach-pregnant` are refused for them.

## Fine sliders

`features: {'nose-scale-vert': 0.5, 'chin-width': -0.4}`, each -1 to 1, where 0 leaves the body as it is. A wrong name lists
the close ones. Put the group in front of the name: `nose-` + `hump` = `nose-hump`.

| group | sliders |
|---|---|
| `cheek-` | bones, inner, trans, volume |
| `chin-` | bones, cleft, height, jaw-drop, prognathism, prominent, triangle, width |
| `ear-` | flap, lobe, rot, scale, scale-depth, scale-vert, shape-pointed, shape-round, shape-square, shape-triangle, trans, wing |
| `eyebrows-` | angle, trans |
| `eye-` | bag, bag-height, corner1, corner2, epicanthus, eyefold-angle, eyefold, height1, height2, height3, push1, push2, scale, trans |
| `forehead-` | nubian, scale-vert, temple, trans |
| `head-` | age, angle, back-scale-depth, diamond, fat, invertedtriangular, oval, rectangular, round, scale-depth, scale-horiz, scale-vert, square, trans, triangular |
| `mouth-` | angles, cupidsbow, cupidsbow-width, dimples, laugh-lines, lowerlip-ext, lowerlip-height, lowerlip-middle, lowerlip-volume, lowerlip-width, philtrum-volume, scale-depth, scale-horiz, scale-vert, trans, upperlip-ext, upperlip-height, upperlip-middle, upperlip-volume, upperlip-width |
| `neck-` | back-scale-depth, double, scale-depth, scale-horiz, scale-vert, trans |
| `nose-` | base, compression, curve, flaring, greek, hump, nostrils-angle, nostrils-width, point, point-width, scale-depth, scale-horiz, scale-vert, septumangle, trans, volume, width1, width2, width3 |
| `hip-` | scale-depth, scale-horiz, scale-vert, trans, waist |
| `torso-` | muscle-dorsi, muscle-pectoral, scale-depth, scale-horiz, scale-vert, trans, vshape |
| `foot-` | scale, scale-depth, scale-horiz, scale-vert, trans |
| `hand-` | fingers-diameter, fingers-distance, fingers-length, scale, trans |
| `leg-` | valgus |
| `lowerarm-` | fat, muscle, scale-depth, scale-horiz, scale-vert |
| `lowerleg-` | fat, muscle, scale-depth, scale-horiz, scale-vert |
| `upperarm-` | fat, muscle, scale-depth, scale-horiz, scale-vert, shoulder-muscle |
| `upperleg-` | fat, muscle, scale-depth, scale-horiz, scale-vert |
| `lowerlegs-` | height |
| `upperlegs-` | height |
| `buttocks-` | volume |
| `stomach-` | pregnant, tone |

## Where it comes from

The body, its sliders and its skin weights are data from [MakeHuman](http://www.makehumancommunity.org), released by its makers
as CC0 (public domain). None of MakeHuman's program code is used. `tools/bake-human.mjs` packs that data into
`core/people/human.bin`. The code is in `core/people/` (file by file in the [README](../README.md#files)). Tests:
`npm test -- --only=people`, or `node tools/people.test.mjs core`, `hair` and `wardrobe` side by side.
