# Cockpit text surfaces

The cabin names a readout with a `screen-<source>` mesh. Its UV corners are
top-left `(0, 0)`, top-right `(1, 0)`, and bottom-left `(0, 1)`. Node transforms
apply before the game derives the screen frame. Names must be unique. Empty
screens, missing UV corners, and duplicate names fail at the model boundary.

One screen can serve several sources: `screen-<a>+<b>` serves `a` and `b`
(`cockpitScreenFor`). Its sources share one face and stack in the order the
game writes them, as on the fallback. A source may be named by one screen
only; two screens that name the same source fail at the model boundary.

`cockpitScreenFrames` discovers all names. There is no required screen list.
`cockpitCanvasFace` mounts faces directly on those frames at a fixed stand-off
in cabin kilometres, and `cockpit-text.ts` owns their text
rendering. Canvas dimensions follow the screen aspect, so a portrait screen
does not stretch a landscape texture. Plain text wraps at word boundaries on
portrait faces before the font fit. Readings update while the pilot looks
at another console. Static `label-*` and `key-*` meshes remain equipment labels.

| Source | Reading |
| --- | --- |
| `radar` | Scanner and contact hologram |
| `flight` | Speed and velocity reference |
| `target` | Target, designation, range, ETA and relative speed |
| `status` | MODE, THR, ASSIST and CHARGE |
| `lasers` | Armed fire group |
| `combat` | Shields, heat, hull temperature and fuel scooping |
| `course` | Set course |
| `ore` | Mined ore, fragments and hold |
| `survey` | Selected rock's survey reading |
| `notices` | Scoop, offence, mining and escape-pod messages |
| `prompt` | Cruise, jump, docking and first-day guidance |
| `clearance` | Docking clearance or its refusal |
| `radio` | In a ship with the deck, the one line for a call the pilot cannot see |
| `missiles` | Missile lock, incoming warning and ECM |
| `controls` | First-day flight controls |
| `prototype-combat` | The optional combat study's readings |

Any screen without a live producer stays unpowered, including the courier's
`screen-systems`. The Longwall bridge's `screen-drillcam` has one now: see
below.

## The Longwall bridge

The cabin is chosen by flown hull (`cabinForHull`, #1198); every hull without
a row flies the courier's. The bridge's mining console has its own painted
faces: `survey`, `ore`, `drill`, `anchor`, `stance` and `lasers`
(`src/miner-faces.ts`). They own those sources, so `CockpitReadouts` keeps the
reading and paints nothing for it on the fallback console. `radar`, `flight`,
`target`, `status` and `notices` use the ordinary text path on the pilot's
console. With no `screen-fallback`, the remaining sources share the emergency
console. Without `?mining=1` the survey, drill, anchor and stance faces read
`MINING OFF`.

While fine mode is active, the Longwall's drill-contact monitor also shows
`RANGE` in metres and `CLOSE` and `SLIDE` in metres per second. These rows
refresh every frame, alongside the existing contact and gap. Leaving fine mode
restores the ordinary rows. The mining seat (key 5) faces this console; key 7
widens the field of view. Cockpit glass omits the fine-mode line; chase view
keeps it.

## The Longwall bridge's drill camera

`screen-drillcam` is a live feed rather than a text source (#1229). A second
camera (`src/drill-camera-pass.ts`) draws the near scene into a 640 x 307
off-screen target, and the screen shows that target under an overlay canvas.
The overlay reads `DRILL CAM` and the pass's own frame clock (`TCR
hh:mm:ss:ff`), so a picture that stops advancing cannot pass for a live one;
when the pass is not drawn the same line reads `FEED OFF` over the dark screen.

The mount and lens are `src/drill-camera.ts`'s: 1.5 m aft of the cutter's bow
plane, 4.8 m below the keel line and 7 m to port, outside the rotor's ±5.5 m
square, aimed four metres past the rotor's face. That is the study's contact
close-up (`spikes/miner-cockpit/screens/drillcam.png`) derived from the hull's
cutter box, because the study authored the fixture as an image and no numeric
mount.

The pass runs only when all of these hold: the flown hull's cabin is the
bridge, the view is the cockpit, the drill is out, the screen's own centre is
inside the camera's frame, the quality side is high, and the caller asks for
it. It shows the rotor's `feed` part, which the cockpit's hull occlusion hides,
for its own render only, and pins the shadow map while it draws (the same
second-render argument #241 records for the GTAO pass).

**At the normal 60° field of view the mining console's lower row, drill camera
included, is below the frame.** The feed is seen at the wide 80° field of view
(key 7); until then the screen's centre is not in frame and the pass does not
run. The screen's position is #1198's design and this node did not move it.

## Missing surfaces

`screen-fallback` is the one fallback console. The game combines unmatched
text sources there and fits their lines within that opaque face. Missing radar,
flight and target screens receive separate parts of the same console through
`routeCockpitSources`; text uses the remaining part. If the model omits even
the fallback, the game supplies an opaque emergency console below the forward
sightline, at `emergencyConsoleFrame()` in cabin coordinates. No missing source
falls back to the glass.

The courier GLB, authored in `spikes/courier-cockpit/build_model.py`, has
one centre display set into the dashboard brow (`screen-fallback`, which
carries `status` and every source without a screen) and a housing on each
side pod with one shared screen: `screen-notices+lasers` and
`screen-ore+survey`. Its original screens and static captions
remain. World markers, target labels, the reticle and docking geometry keep
their spatial positions; they are bearings rather than stationary readouts.
Chase view retains its existing spatial cues and event notices.

## Verification

`tests/cockpit-text.test.ts` decodes the shipped courier and
`scripts/fixtures/cockpit-text-cabin.glb` through the GLTF loader. The second
fixture has moved, differently sized survey and ore screens, no flight screen,
an unpowered systems screen and a fallback. It represents a different cabin
contract; `probe-miner-cockpit.mjs` checks the bridge itself.

`probe-live-cockpit.mjs` compares actual face pixels with the complete reading
and a source-omitted control. The status checks vary live flight state at both
viewports. It also installs the alternate GLB through `Game.buildCockpit`,
checks visible ore and survey faces, reads the missing flight instrument on its
fallback, and checks the unpowered systems material. The fixture stays inside
the cabin camera planes. The combat, missile, fire-group and notice probes read the new face
canvases. Glass-band and translucent-plate layout assertions are superseded by
the opaque physical faces; simulation projection tests remain in the unit tier.

The courier before/after capture and changelog sentence require the principal's
approval before merge. Passing automated checks does not supply that approval.

## Courier A in flight

Every ship a pilot can buy flies this deck, except the Longwall (`hullHasDeck`,
`src/cockpit-eye.ts`, #1716). Where this section says the Courier, it means all
of them. The Systems page carries the flown ship's name. The Courier has its own
drawing there, and the other ships share a neutral one.

The three-screen Courier deck takes the same instrument data and reads the
current frame's cockpit text before the original face renderer. Other cabins
and the loading fallback keep the original mapping above.

| Where | Readings |
| --- | --- |
| Port summary and Flight | Speed, frame, inertial speed, assist, throttle, shield, hull, heat, weapons and hails. Flight separates fore and aft shields and shows energy. |
| Centre | Scanner contacts, elevation stems, range, mode, spool or jump countdown and charge |
| Starboard summary and Target | Name, designation, range, estimated arrival time, relative speed, berth, course, cargo and fuel. Target adds registry, standing, manifest and scan age when recorded. A local docking approach shows entry axis, corridor and roll. While a call waits or a conversation is open, the summary shows that instead (`communications.md` §9). |
| Persistent strip | Hull and ejection alarms, notices, missiles, ECM, clearance, a call that the pilot cannot see, combat, scoop, guidance and survey. Ore appears during mining or survey. |
| Port → Systems | All active text sources including first-day help, ore, combat and drive state, plus separate shield banks, hull, energy and heat |

The strip stays visible on a focused page. Each update replaces expired
messages with the current readings. The selected station owns the reserved
berth before entry. Once docked, the dock session owns its berth.

See the [integration receipt](../receipts/node-1547-courier-deck.md).

The forward Courier displays, their wells and the alert strip follow the
cockpit lens. Wide mode scales the three displays about the optical centre
by the ratio of wide to normal focal length. A focused page keeps its
reading size. Returning forward restores the currently selected lens.

The two side banks of seven physical keys follow the page order. The illuminated
key marks the current page. On the forward display, the first key on each
bank marks its summary. The starboard SWP key requires a fitted scanner.
Each key has an accessible page name. CMDR and TUNE occupy port keys four and five.

In the Courier, right-click in flight to look down at the radar. The
keyboard defaults are 8 and Alt+↓. A free pointer can also click the
scope. Right-click again or press 2 to face forward. From a free pointer,
the first left-click on the flight glass requests mouse steering. Firing
requires a fresh press with the mouse already captured. Space remains
available for keyboard fire. A console releases mouse steering.

The seven [centre keys](../../spikes/courier-deck/assets.md#centre-display)
control the radar presentation. The focused plot shows the selected
contact's name, distance, relative speed and elevation. A click on a
contact uses the same selection rules as LIST. Repeated clicks on a cluster cycle through overlapping contacts.

Use the seat control (default 5) to look down at the flight controls.
Drag the split lever beside the seat vertically to set assisted throttle
or apply thrust with assist off.
Pull or push the right stick to pitch and move it sideways to roll. Push a
pedal forward to yaw to that side. Releasing a drag ends that input. The
forward control (default 2) restores the flight view. The Longwall retains
its pilot and miner seat switch.
