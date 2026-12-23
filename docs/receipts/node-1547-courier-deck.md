# Courier A flight deck · #1547

## Integration contract

The principal approved the Blender seat and revised sightline on 23 December.
The packed [source and export steps](../../spikes/courier-deck/assets.md)
preserve that study. In-game appearance awaits flight review. The separate
exterior used in the study is a reference. The game’s external ship model,
docking frame, hull physics, projectile direction and collision owner stay
unchanged.

The cockpit uses the existing cabin pass. The 0.04 km per model metre
presentation scale fits the long canopy in the cabin clip range. The eye
and all parts scale together. Only the cabin camera turns or zooms for
instrument inspection. The previous cabin remains available while loading
and on failure. One game instance owns the loaded model and reuses it
across view changes. Both quality levels use the same asset.

The three displays and twenty-one physical selector faces carry projected
HTML and SVG. See the [readout inventory](../specs/cockpit-text-surfaces.md#courier-a-in-flight).
The throttle, stick and pedals use separate pivots. Pointer input contributes
to the existing pilot axes and throttle trim. The controls return to neutral
on release or focus loss and the throttle retains its commanded setting.

## Asset preflight

The shipping model contains 299,724 triangles in five mesh groups and no
embedded display snapshots. The production build emitted 7,847,880 bytes.
The packed Blender file stays outside the build. SHA-256 hashes follow.

- Source `548aa3049024b6c62b4727780839218b0e0680d8733fa4a295beb93d6fa3a620`
- Runtime `2a1dab3966fb8ec60861893e7d2ae3be891b7369010b4dfd6353c473e48332bd`

The geometry checks decode the shipping GLB with Three.js and meshopt. They
sample the eight-degree sightline, check the header, project both page planes
and outermost keys, and raycast the flight controls from the lowered viewpoint.
The original combined study sampled 72,720 sightlines including the exterior.
The nearest forward obstruction along the downward meridian was 8.93°.

## Flight checks

Software Chromium on a direct no-save Coriolis approach showed the three live
displays and the new canopy. Clicking SYS and LIST selected Systems and Contacts
and moved the key light. The forward throttle check reached 0.060 km/s.
The previous flat deck’s screenshots and test results are historical only.

A 1280 × 760 SwiftShader run of the Courier checks in the live cockpit probe
opened Systems with a simulated standard gamepad, selected LIST and MAP,
returned by gamepad, changed radar range without firing and restored full
range. The starboard controls requested clearance and engaged the docking
computer. It docked at station-trade, saved without faults, reopened there
after reload and launched back to flight with the deck visible.

With 20 warm-up frames and 60 samples per setting, median and p95 frame
intervals in milliseconds were 124.7 / 143.1 at low and 252.8 / 305.1 at
high during loading, then 118.5 / 132.6 and 241.5 / 272.8 with the deck.
These software timings measure frame pacing under load. They cannot isolate
GPU cost. The final hardware smoke run (including combat and both quality
levels) and Sage reports belong on PR #1552. No physical pad was tested.

## Integrated controls

The software browser dragged the left throttle, tilted the right stick
and pressed the right pedal. It read throttle trim, pitch, roll and yaw,
then confirmed neutral input after release. All thirteen available selectors
on the standard ship reported the expected page. The ship returned from
Journal to forward flight at 0.103 km/s. The equipped sweep is a separate
check. The focused run passed 134 tests across ten files, including
normal and wide projection and a ray to each of the four moving controls.

The scanner-equipped flight check then selected SWP with the physical key
and activated Sweep. The same run requested docking clearance from Target
and matched the forward and focused berth readings to the docking snapshot
(`overhead-deep`). Returning forward and applying throttle reached 0.060 km/s.

## Panel and control refit

The side housings sit farther outboard and the switch trays clear the
outer keys. Rays to four points on each outer key clear the fittings.
The earlier control test checked both throttle grips at five positions and verified
the stick base fasteners belong to the fixed shell. A separate assertion
checks intermediate stick and pedal positions during a 60 Hz step.

At 1120 × 700 the map ended 3.25 CSS pixels above the footer. Controls,
Contacts, Comms and Hold reported 17.02 px before the screen transform.
The local captures are `built-courier-fit-front.png`, `built-courier-fit-left.png`,
`built-courier-fit-left5.png`, `built-courier-fit-right1.png`,
`built-courier-fit-right4.png` and `built-courier-fit-controls.png`.

On the Coriolis approach the split throttle set 53.6% and the panel handle
returned it to idle. A first run pushed both handles forward and reached
full throttle, ending the flight before the other controls could be checked.
The repeat run registered −0.536 pitch, 0.595 roll and 1.0 right yaw.
Each drag released to neutral. All thirteen available keys opened the
expected pages, including Commander fourth and Tuning fifth. Returning
forward and applying throttle reached 0.040 km/s. The refit passed 136
tests across ten files, the production build and project lint checks.


## Heads-down radar

The current Blender model has one split throttle at the seat. The former
panel lever and guide slots gave way to cooling vanes. The current geometry
test checks the split lever at five positions and all three banks of keys.

In software Chromium the right mouse button opened the radar. RNG− stepped
from 10,000 to 1,000 km, RNG+ restored 10,000 km and TRACK chose 10 km for
a station 2.2 km away. FILTER and MODE selected ships and the overhead
plot. RESET restored 3D, all contacts and 10,000 km. ZOOM returned forward.
No radar key fired the laser. Both 8 and Alt+↓ reopened the instrument.
The local captures are `built-courier-radar.png` and
`built-courier-single-throttle.png`.

Full Chromium with SwiftShader granted pointer lock on the first click
without setting mouse fire. A second press set mouse fire. Right-click
opened the radar and released pointer lock. Clicking the overlapping
contacts selected traffic-00 in the station approach group. The overhead
view showed the ship at 1.9 km and −2° elevation in
`built-courier-plan.png`. Returning forward reached 0.060 km/s.
The run also logged a Three.js invalid bounding sphere in the world
composer and missing favicon requests. The interaction assertions passed.

The focused run passed 341 tests in 17 files, build, formatting, lint and
launcher wiring. The gun-feedback probe now uses a lockable browser.
The initial 900 ms sample produced five frames against a pacing bound
of six. The rerun kept the bound and waited for at least 18 frames.
All 11 checks passed, with nine sounds in 18 frames over 1.8 simulated
seconds. Mouse capture produced zero tracer pixels and no additional
shots. The next press produced 48 cyan pixels and two additional shots.
These software runs shared the machine with Ranger and measure no
hardware performance. The full suite was not run.
