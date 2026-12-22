# Gesture family: mech

Machines that move: suspension, pistons, engines, guns, servos, gauges, antennae, hatches, gears, springs,
clanking robot steps, lights, wipers, telescopes, robots running out of power, cars pulling away and braking,
engines starting and stalling, and rotors spinning up. 18 kinds, in
`core/gestures/mech.js`. Tests: `node tools/gestures/run.mjs mech`. Demos: `node tools/gestures/demos/mech.mjs`
(writes `models/gx_mech_*.rig.json`; render them with the rig-forge `render` tool, clip = the kind name).

## How the family works

- **Mechanical motion is mostly damped springs.** Something is hit fast (ease `out`), rebounds past rest, dips,
  and settles. The kinds write those peaks as a chain of beats with smooth eases between them, plus a decaying
  `wiggle` for the high-frequency buzz on top.
- **Suspension keeps the wheels planted.** `suspension()` finds the struts (slide joints with a vertical axis, or
  leaf bones named strut/shock/damper that scale) and the body they carry. A "rise" for each strut is fitted to a
  plane (heave + pitch + roll of the body about its head) and each strut slides by exactly the amount that puts its
  wheel hub back where it was. The strut beats share the body's timings and eases, and the strut value is linear in
  the body motion, so the wheels stay down to a few millimetres (small-angle exact). It is solved at the wheel hub
  (the first hinge under the strut), so wheels set out to the side of their struts stay planted when the body rolls.
  Coil bones (leaf children of a strut named coil/spring) squash with their strut. `strut_flex`, `engine_idle`,
  `recoil`, `antenna_whip`, `drive` and `engine_start` all use it, so a gun or an engine on a buggy flexes its springs.
- **Loops that run forever** (rumble, needle jitter, crank strokes, spinning) use sines with a whole number of
  cycles per loop, so the clip ends exactly where it starts. Effects in flight across the loop point (exhaust puffs,
  hammer strikes offset per piston, clanks near the end of a walk) are written over three loops and wrapped.
- **Limits are respected.** Anticipations, overshoots and rattles are clamped or made one-sided where a joint sits
  against its stop, so `check` reports no joint-limit hits on the demos. `amount` above 1 never pushes a joint past
  its limit: struts, rams, wipers, hatches, gauges and slide springs stop at about 90% of their travel and the reply
  carries a note saying so (strut_flex pulls the body's motion toward the wheels' instead, so the wheels never sink).
- **`speed` is tempo everywhere.** Rate-based kinds (piston_pump, wiper, blinker, gear_spin, engine_idle, rotor_spin,
  drive) multiply their rate by `speed` as well as shortening the clip, and one-shots (recoil, antenna_whip, strut_flex)
  write their timings in their own seconds and map them onto the clip, so `speed`, `duration` and `into` never push a
  beat outside the clip. Physics that cannot speed up (a hop's flight time) is made smaller instead, with a note.
- **Wheels do not skid.** The body pitches and rolls about its head, which sits above the hubs; the suspension shifts
  it fore/aft and sideways by the matching amount so the hub line stays put (a few millimetres at most).
- **Follow-through.** Antennae on a sprung body whip after every jolt in strut_flex, drive and engine_start too, not
  just in antenna_whip.
- **Fallbacks never grab the wrong bones.** Suspension struts (vertical slides carrying a wheel hinge, or bones named
  strut/shock/damper) are never taken for pistons or telescope stages. A housing that shudders is the first jointless
  ancestor, never a slide or hinge. A quadruped's front legs (upperArm bones that reach the floor) are treated as
  legs, never as arms that hang.
- **Errors name the param.** A misspelt bone says which param and the closest bone: `gesture strut_flex.struts: no
  strut 'strut_fx.R'; did you mean 'strut_f.R'?`, `gesture engine_idle.exhaust: no bone 'exhuast' (did you mean
  'exhaust'?)`.

## Kinds

### strut_flex
Suspension compresses and rebounds while the wheels stay planted.
- `mode`: `land` (default: a drop onto the wheels, nose-heavy, rebound, settle), `bump` (driving over a bump: front
  wheels ride up, then the rear a wheelbase later; the wheels spin whole turns and a bump part rolls under them),
  `hop` (crouch, spring up, wheels droop in the air, land, settle), `idle` (a slow breathing bob and sway, seamless),
  `lowrider` (hydraulics: nose up, tail up, side to side, a final bounce).
- `struts` (default: vertical slide joints, else leaf strut/shock/damper bones), `body` (default: their common
  parent), `stroke` (m), `height` (hop), `ground` (bump: show the bump).
- Example: `{op:'gesture', kind:'strut_flex', mode:'bump'}`
- Needs: struts as slide joints (`set_joint {bone, type:'slide', axis:'y', min, max}`) with the wheel hanging off
  each strut (a hinge child), or leaf strut bones pointing down from the body to the ground (they scale).
- `amount` above 1 is held to the struts' travel (the body moves closer to the wheels' path; a note says so); `hop`
  jumps lower when the clip is too short for the flight (physics: sqrt(2H/g)), with a note. The buggy's antenna whips
  after every jolt (follow-through).
- Render note (`gx_mech_strut_*`): good. Land/hop/bump read clearly in side view; the coils visibly squash. Known
  limit: in a roll (lowrider side hits, idle sway) the wheels tilt with the body, because a hinge wheel on a slide
  strut cannot counter-roll; side rolls are kept small for that reason.

### piston_pump
Pistons pump in their cylinders.
- `style`: `crank` (default when there is a crank hinge) or `hammer`. Crank: if the crank carries a pin (its part
  farthest off its axis), the piston follows the pin exactly (Scotch-yoke kinematics, any pin placement); flywheels
  or wheels on parallel axles turn with the crank; the housing buzzes once per stroke. Hammer: wind-up (or a rattle
  when the ram is stowed against its stop), a hard strike, a rebound, a slow return, the housing shudders.
- `pistons`, `crank`, `slam` (`out` = press/punch, `home` = draw back and slam home like a pile driver), `rate`
  (strokes/s), `stroke`.
- Example: `{op:'gesture', kind:'piston_pump', style:'hammer'}`
- Needs: slide joints (named piston/ram/plunger/pump/hammer/press, else any slide that is not a suspension strut);
  optionally a crank hinge. The housing that shudders is the first jointless ancestor (nested rams work). `rate` is
  multiplied by `speed`; `amount` cannot push a ram past 92% of its slide.
- Render note (`gx_mech_piston`: a little steam engine with a slotted yoke; `gx_mech_hammer`: a two-ram press):
  good. The pin stays in the yoke slot all the way round (test: drift < 5 mm).

### engine_idle
An engine ticking over: a seamless rumble (fast buzz + a slow loping rock + a yaw shimmy) on the body, and smoke
puffs popping out of the exhaust in time with the lope, drifting back and up, growing, fading. On a sprung body the
wheels stay planted. Each puff is four soft balls, each a see-through core inside a haze and a mist shell (45% / 20% /
9%, 16 segments, a faint self-light that flattens the shading), so it reads as smoke, not as a stone; see-through
parts cast no solid shadow. recoil's gun smoke and engine_start's puffs use the same clouds.
- `body`, `exhaust` (point; default the tail of a bone named exhaust/pipe/stack/chimney/muzzle/funnel), `puffs`,
  `rpm` (2 = fast idle, 0.5 = lazy diesel), `size` (default 4.5% of the model height; grows about 2.6x),
  `color` (default `#b9bcc4`, a light grey that reads on any background).
- Example: `{op:'gesture', kind:'engine_idle', exhaust:'exhaust.tail', rpm:1.5}`
- Needs: nothing (runs on a humanoid with zero params: a shiver); an exhaust bone for smoke.
- Render note (`gx_mech_engine`): 2026-11-24 review fix: the puffs were opaque faceted grey balls ("stones,
  popcorn") and small; now soft see-through clouds about twice the size. Best seen from behind (yaw 140). The rumble
  needs playback to read.

### recoil
A gun fires: a muzzle flash pops (glowing core, cone and four spikes, 3 frames), the barrel slams back on its
slide and runs out again, the mount kicks up with a snap and settles, smoke drifts from the muzzle, a yaw hinge
shudders, and the vehicle rocks back on its suspension (the side the gun points at lifts).
- `gun`, `muzzle` (point), `count`, `every`, `kick` (m), `flash`, `smoke`. One-shot by default. Timings are in the
  kind's own seconds and map onto the clip, so `speed`, `duration` and `into:'walk'` work; fast fire (`every` 0.08)
  gets up to six smoke lanes.
- A hand-held gun (no hinge mount, the gun under a hand): the hand flips up, the forearm and upper arm follow a beat
  later and the chest rocks back (an IK target on the arm is kicked back and up instead, when there is one). The
  flash is sized from the barrel's bore, not its length.
- Example: `{op:'gesture', kind:'recoil', count:3, every:0.4}`
- Needs: a bone named barrel/gun/cannon/muzzle/weapon. Better with a slide joint along the barrel and a horizontal
  hinge mount above it.
- Render note (`gx_mech_recoil` turret, `gx_mech_recoil_buggy`, `gx_mech_recoil_hand` pistol at the hip): good. The flash is bright but reads as a solid
  shape (the renderer has no bloom).

### servo_scan
A robotic look-round: a turret, sensor or head snaps between look positions (overshoot, a jittery servo settle, a
small hunting twitch mid-hold), the tilt servo lagging a beat behind, back to centre.
- `bone` (default: a vertical hinge named turret/head/sensor/camera/dome/radar, else the head), `tilt`, `range`
  (deg), `stops` (default 5; with `into` or a set `duration`, as many as fit at about 0.75 s each).
- Example: `{op:'gesture', kind:'servo_scan', range:60}`
- Needs: a vertical-axis hinge or a free head bone. Zero params on a humanoid.
- Render note (`gx_mech_scan`): good in stills; the character is in the timing.

### gauge_flicker
A dial needle jitters round its reading, surges into the red, shivers against it, drops back with an undershoot,
a second smaller surge, and settles.
- `needle` (a hinge, or a free bone with `axis`), or `at` to BUILD a gauge (chrome bezel, cream face, ticks, red
  zone, needle on its own hinge) on that bone: `facing`, `size`. `value` (resting reading, deg), `surge` (deg).
- Example: `{op:'gesture', kind:'gauge_flicker', at:{at:'body.tail', offset:[0,0,0.05]}}`
- Needs: a needle bone, or a point on a bone.
- Render note (`gx_mech_gauge`): good; the needle reaches the red ticks on the surge.

### antenna_whip
A springy antenna whips after a sudden move: the body lurches (stop = brakes, start, hit = a side knock), the tip
flings the other way, the bend travels up the chain (phase lag per segment), and it wobbles out in a decaying
ellipse. One-shot.
- `chain`, `jolt` (`stop`|`start`|`hit`|`none`; default `stop`, or `none` with `into`), `dir`, `at` (time), `hz`.
  The lurch never goes to a head or neck (a robot's head antenna lurches its chest). The lurch squeezes into short
  clips; the wobble stays physical and decays faster so it settles before the end.
- Example: `{op:'gesture', kind:'antenna_whip', jolt:'stop'}`
- Needs: a chain of free bones named antenna/aerial/whip/mast/feeler/stalk (2+ bones bend best).
- Render note (`gx_mech_antenna`): good; a clear forward S-bend at 0.3 s and a back-whip at 0.5 s, with a nose dive.

### hatch
A hinged hatch / door / lid pops its latch, swings open (snap: it overshoots and bounces against its stop), holds,
lifts a touch (anticipation), falls shut under gravity, rebounds twice, and the body shudders on each clunk.
- `bone`, `angle` (deg; default 88% of the hinge limit, so the overshoot just reaches the stop), `axis` (free bone),
  `close`.
- Example: `{op:'gesture', kind:'hatch'}`
- Needs: a hinge named hatch/door/lid/cover/flap/hood/canopy/visor/trunk/panel/gate (or a free bone of that name).
  Opening direction: the side that swings out of the parent (a lid lifts, a door swings out of its cabinet); the
  limit sign wins when there is one. A free door bone that runs across its width gets a vertical hinge at its head.
  `amount` scales the opening, up to the limit.
- Render note (`gx_mech_hatch`: a treasure chest; `gx_mech_hatch_door`: a cabinet door with no joint): good.

### gear_spin
Gears, cogs, pulleys and fans spin linked. Meshing gears (parallel axes, centres one pitch radius apart) turn the
other way at their tooth ratio (teeth counted from a patterned part on the gear), gears on a shared axle turn
together (axle-mates always win), the rest follow the driver like a belt (ratio rounded to quarters).
- `mode`: `run` (default; the loop length is chosen so every gear makes whole turns), `tick` (clockwork: one
  driver tooth per tick with a snap and a shiver; loops seamlessly when the tick count makes whole turns, else plays
  once), `spinup` (speeds up, at least two driver turns, coasts past its mark and rocks back, each gear by its own
  ratio so the mesh holds; one-shot). `gears`, `driver`, `rps`, `ticks` (both multiplied by `speed`).
- Example: `{op:'gesture', kind:'gear_spin', mode:'tick'}`
- Needs: hinge bones named gear/cog/wheel/pulley/sprocket/fan/rotor/flywheel/drum.
- Render note (`gx_mech_gears`, `gx_mech_gears_tick`): good. Teeth interleave only if the rig's tooth phases do
  (the kind keeps exact ratios, so a well-phased rig stays meshed).

### spring_boing
A coil spring is pushed down (squash, fatter coils, a little tremble), lets go, shoots up past its length and
boings out; whatever sits on top rides it exactly and wobbles (bobble-head).
- `spring` (a leaf bone that scales, or a slide joint), `riders` (default: bones whose head is at the spring's
  tail), `squash`, `boing`.
- Example: `{op:'gesture', kind:'spring_boing'}`
- Needs: a leaf bone named spring/coil/bellows/boing/pogo; the thing on top must be a sibling (not a child) so the
  spring can scale. Squash is clamped to 8%..100% of the length; a slide spring squashes only as far as its limit and
  the floor allow, and its boing never swings past them.
- Render note (`gx_mech_spring`: a jack-in-the-box): good, very readable.

### clank_step
Layer onto a walk: every footfall lands with a heavy mechanical clank: the torso SINKS onto the hips (the weight
landing, then a snap back), jolts and shudders, the chest buzzes, the head and arms rattle a beat later
(follow-through), antennae and tails flick, and soft grit squirts out from under the sole that struck: five
see-through balls tucked under the sole (heel and toe, both sides, and the toe) that billow out and up and thin away.
The dust is placed under the foot AT TOUCHDOWN (the sole centre, ankle to toe tip), and while that foot slides back
(an in-place treadmill walk) the dust rides with it, so it stays round the foot that struck; on a travelling walk the
planted foot is still and so is the dust.
- `feet`, `weight` (2 = a lumbering mech), `dust`, `color` (default `#c4b498`). Use with `into:'walk'`.
- Quadrupeds: front paws (hand.L/R) that reach the floor count as feet, and bones that carry a planted foot (a
  quadruped's spine and chest) do not jolt, so no paw skids; the head and tail take the clank.
- Example: `{op:'gesture', kind:'clank_step', into:'walk', weight:1.5}`
- Needs: a walk clip (feet that touch down; in-place walks whose feet never stop are read by their lowest point).
- Render note (`gx_mech_clank`, `gx_mech_clank_quad`): 2026-11-24 review fix: the dust looked like flat faceted
  pebbles lying between the feet, at the contact's mid-stance point rather than under the foot that struck; and the
  demo was the fleshy humanoid in a box helmet. Now soft dust under the striking foot, and the demo is `tinRobot()`
  (no flesh: metal tubes, ball joints, rigid boots, a glowing visor) at weight 1.4, so a still reads as a machine.
  The sink and rattle still read only in playback. (The procedural humanoid walk used to land toe first and slide
  back on tiptoe; it now lands heel first and plants the foot flat, so the dust is under the front foot as it strikes.)

### blinker
A light flashes: a glowing halo (a hot core + a soft glow; blink/double/alternate also get a wide faint flare and a
four-point star of light round the lamp, perpendicular to `facing`) pops on with a little overshoot and snaps off.
Every see-through light part has a dark base colour and emits the light's colour at strength 1: a bright base plus a
strong glow saturates to a washed-out beige/white instead of the light's colour.
`blink`, `double` (aircraft strobe), `pulse` (slow breathe), `beacon` (two beams turning, rotating-light style),
`alternate` (several lamps alternating, hazard lights).
- `lights` (default: bones named light/lamp/beacon/blinker/led/bulb/strobe/siren), or `at` + `facing` to build a
  lamp; `pattern`, `rate` (flashes/s; beacon turns/s; times `speed`), `color` (default orange `#ff8a1a`), `size`;
  `amount` grows the halo, flare, star and beams. Beacon beams fade along their length (four see-through frusta,
  55% -> 12%, plus a hot narrow core near the lamp) and tilt up by their own spread, so the lower edge stays level with
  the lamp and the beams sweep over the roof the lamp sits on instead of through it. Flashes are wrapped across the loop (none dropped at the seam); the double strobe is frame-sized
  (two frames on, two dark, two on) so it survives the 30 fps bake. `alternate` with one lamp warns.
- Example: `{op:'gesture', kind:'blinker', pattern:'beacon', color:'#ff3020'}`
- Render note (`gx_mech_blinker`, `gx_mech_blinker_panel`): 2026-11-24 review fix: the beams were dull khaki
  see-through cones that read as paddles and cut through the cabin roof, and the panel strobe was a tiny green dot.
  Now orange beams, brightest at the lamp and fading out, above the roof; a beam pointing at the camera shows as an
  orange flare; the strobe flashes with a star and a flare about seven lamp radii across. A tall antenna on the roof
  still passes through a beam as it sweeps (light, so it does not hide it).

### wiper
Windscreen wipers sweep out and back: a flick of overshoot at the far end, a squeaky judder mid-sweep, a bounce off
the park stop, a beat of lag between arms, a pause at park.
- `wipers` (hinges named wiper/wipe/paddle/sweep), `angle`, `rate` (sweeps/s), `pause` (s; 1.5 = intermittent).
  The sweep plus its flick stays inside the hinge limit; `rate` and `pause` follow `speed`.
- Example: `{op:'gesture', kind:'wiper', rate:1.2}`
- Render note (`gx_mech_wiper`): good (the demo's mirrored axes give opposed, bus-style wipers).

### telescope
Telescoping stages shoot out one after another, each snapping to its stop, the top wobbles; a turning head on top
looks left and right; then the stages drop back in tip first and bottom out with a clunk. A periscope, pop-up
mast, landing leg, crane boom.
- `stages` (default: the longest parent-to-child run of slide joints that are not suspension struts; given stages
  must run base to tip), `look`, `hold`, `retract`. The head that looks round is a vertical hinge on top, or a free
  bone named head/scope/sensor/camera/eye/dome/radar/turret.
- Example: `{op:'gesture', kind:'telescope', hold:2}`
- Needs: slide joints chained (each stage a child of the one before).
- Render note (`gx_mech_telescope`): good.

### power_down
A robot runs out of juice: two servo twitches, then it sags joint by joint (head, neck, arms, forearms, chest,
spine, antennae), catching once before giving up; `reboot` (default) hangs there, jerks awake in stiff stepped servo
moves from the core outwards, shakes, stands ready; `off` stays down (one-shot).
- `mode`, `sag`.
- Example: `{op:'gesture', kind:'power_down', mode:'off'}`
- Needs: a humanoid-ish body (head / spine / arms; free joints). Zero params on the humanoid template; layers into
  a walk.
- With no clip underneath, the hips sink and the knees buckle, solved exactly in the side plane so the feet stay
  planted (within a few millimetres mid-move). On a quadruped the front legs (upperArm bones reaching the floor) are
  legs: they buckle like the hind legs, the spine does not slump (it carries them), and the head, neck and tail droop.
- With `into` a short loop, the clip spans whole loops of it (a 1.1 s walk becomes 4.4 s) so the collapse has room.
- Render note (`gx_mech_power`, `gx_mech_power_quad`): good; the slump reads as a switched-off robot, and the dog
  sags on bent legs with its head and tail down.

### drive
A vehicle pulls away and brakes. The wheels roll exactly the distance travelled (they share the travel's times and
eases, so they never skid), the body squats back as it accelerates (nose up), dives on the brakes, lurches forward
at the stop and rocks back past rest to settle; the engine revs first; antennae whip with each change. One-shot.
- `mode`: `go_stop` (default: rev, pull away, cruise, brake), `go`, `stop` (arrives at speed). `top` (m/s, default
  1.2 model heights per second, times `speed`), `travel` (default true: the topmost bone moves the whole vehicle;
  false = on the spot, like a dyno), `struts`, `body`.
- Example: `{op:'gesture', kind:'drive'}`
- Needs: suspension as strut_flex finds it, wheel hinges under the struts, and a root bone above the body for travel.
- Render note (`gx_mech_drive`, `gx_mech_drive_dyno`): good. The squat (rear coils short, nose up, antenna flung
  back) and the dive at the stop read in a side view. The camera frames the start pose, so with travel the buggy
  drives toward the edge of the frame.

### engine_start
An engine starts or stalls. `start`: the starter whines and the body lurches in rhythm (compression strokes), two
coughs of smoke, then it CATCHES with a big roll and a black puff, revs a touch high and settles into a rumbling idle
with regular puffs. `stall`: the idle falters, three sputters with puffs, a last big shudder, it rocks to rest like a
stopped pendulum, and a last slow wisp drifts up. One-shot; on struts the wheels stay planted.
- `mode`, `body`, `exhaust` (point; default an exhaust/pipe/stack/chimney bone), `color`, `size`.
- Example: `{op:'gesture', kind:'engine_start', mode:'stall'}`
- Needs: nothing (zero params on a humanoid: a shudder); an exhaust bone for smoke.
- Render note (`gx_mech_engine_start`, `gx_mech_engine_stall`): good. At the catch the dark clouds pour out of the
  pipe, the body rolls and the antenna flings sideways.

### rotor_spin
Propellers, rotors and fans. `spinup` (default): a kick and a stutter as the engine catches, then constant
acceleration into a steady spin; a see-through blur disc (with a denser ring at the blade tips) appears when the
blades are fast; the airframe leans against the reaction torque while the rotor speeds up, and buzzes. `run`: a
seamless loop of whole turns with the disc on. `winddown`: slows to a stop, the disc fades, a little rock back on
compression, and the airframe leans the other way.
- `rotors` (default: hinges named rotor/prop/propeller/blade/fan/turbine/impeller/spinner), `mode`, `rps` (times
  `speed`), `blur`, `alternate` (neighbouring rotors counter-rotate: a quadcopter's torques cancel), `color`.
- Torque is weighted by rotor size squared, so a tail rotor barely counts.
- Example: `{op:'gesture', kind:'rotor_spin', mode:'spinup'}`
- Needs: hinge bones with the blades as parts on them.
- Render note (`gx_mech_rotor_spinup`, `gx_mech_rotor_run`, `gx_mech_rotor_winddown`: a small helicopter): good.
  The blur disc reads as a spinning rotor in a still.

## Demo rigs (tools/gestures/demos/mech.mjs)

`buggy()` (slide-joint struts with coils, spinning hinge wheels, antenna chain, beacon, exhaust, wipers; `gun:true`
adds a turret), `turret()`, `engine()` (crosshead + Scotch-yoke crank + flywheel), `press()`, `gears()`, `panel()`,
`crate()`, `jack()`, `periscope()`, `robot()` (humanoid walk + tin helmet + antenna; power_down and tests),
`tinRobot()` (the humanoid walk skeleton with no flesh, built from metal parts: the clank demo), `heli()` (main and tail rotor),
`gunman()` (a humanoid with a pistol in the right hand), `cabinet()` (a jointless door bone across its width). Each
demo's `check` score matches the same rig without the gesture.

## Testing

`node tools/gestures/run.mjs mech`: 153 checks. Beyond each kind's defaults, measured motion and loop closure, the
file has a regression block for every defect an independent review found: hangs on short clips; crashes at
`speed:2`, a short `duration`, `into`, fast fire and `amount` 2.5; amount overrunning joint limits; speed not
changing tempo; suspension struts taken for pistons; quadruped forelegs splayed; wheel skid; flashes dropped at the
seam; and errors that named the wrong param. It also checks the new kinds: the wheels roll exactly the distance
driven, the catch is the biggest lurch, the rotor accelerates to its rate, the disc appears only when it is fast,
and counter-rotating props cancel. The 2026-11-24 visual review block checks that smoke and dust parts are
see-through and smooth, that beacon beams glow in the light's own colour, fade along their length and stay above the
roof, that a strobe has its flare and star, and that clank dust stays round the foot that struck while it is up. GLB playback is checked exactly for strut_flex, piston_pump hammer, engine_idle,
gauge_flicker, telescope, drive, engine_start and rotor_spin. `node tools/glbcheck.mjs` on every demo shows bake
errors of about 1e-6 m or less.
