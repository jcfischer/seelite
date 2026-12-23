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

The three displays and fourteen physical selector faces carry projected
HTML and SVG. See the [readout inventory](../specs/cockpit-text-surfaces.md#courier-a-in-flight).
The throttle, stick and pedals use separate pivots. Pointer input contributes
to the existing pilot axes and throttle trim. The controls return to neutral
on release or focus loss and the throttle retains its commanded setting.

## Asset preflight

The shipping model contains 302,270 triangles in six mesh groups and no
embedded display snapshots. The production build emitted 7,936,660 bytes.
The packed Blender file stays outside the build. SHA-256 hashes follow.

- Source `d3b71e998bf99a2a89a79eeff303786657e5a82f85b1ecae961100413585275f`
- Runtime `9fa8f3e1c0d6db8ba4039cf226eeabcf0000ec6cdbc64c3d2079c185ba72bea5`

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

Hardware frame cost, real-save docking and launch, combat, physical gamepad
review, Sage and final PR smoke still require verification before merge.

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
The control test checks both throttle grips at five positions and verifies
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
