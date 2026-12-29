# The megaship staged in a shipyard is solid

Node #1678 berthed the serviced Rampart inside each shipyard as a picture. Node
#1712 gives it a hull. A pilot who flies into it now gets the same impact, with
the same damage law and the same name, as a hit on the station's own structure.

## Shape

`src/staged-hulls.ts` holds 91 boxes in the ship's own frame: the hull blocks,
and the habitat ring as 24-sided bands with four struts. It imports no Three.js.
The pose comes from the numbers the drawing is placed by, never from the scene.

| Measured on the drawn hull, the same in all three yards | Largest gap |
|---|---|
| Drawn part standing outside the shape | 6.0 m |
| Surface of the shape standing in empty space | 9.7 m |

The largest gap is one bracket near the bow. The armour and fittings of node #1688
stand at most 2.5 m outside.

The welding drones, the plates they carry and the inspection Mite of node #1688
are left out. They move, stand up to about 7 m outside the hull, and have no solid
shape.

## When it exists

It exists only while the finished model is drawn. A yard whose model has not
loaded shows a stand-in, which stays display-only. The megaship hides when
Traffic or a raider comes near, and its solid shape goes with it.

A pilot can be inside the hull when it appears, or be placed there by a save.
The whole hull is then untested until the ship has left it, as for a rock (#960).
In normal flight only the boxes the ship overlaps are untested, as for the
station.

The first version ignored the whole hull after any overlap. Pressing and turning
against the hull could nudge the ship into the next box, and at the Crescent
Slipway it then flew right through. A test holds this now. With the final rule,
172 headless runs pressing and turning put the ship's centre inside a hull box
in 6 cases, at most 22 m deep. The same runs against the yards' own structure
did so in 40 cases, at most 38 m deep.

## Docking computer

**Ruling (principal, 2026-12-28): merge as is, and file the fix separately.** The
fix is node #1753.

The docking computer flies a straight line to the corridor and avoids nothing,
the station included. The megaship is one more thing on that line. Docked runs of
2,406 per yard, from 400 directions at three distances and three starts behind
the berth, as Courier and freighter:

| Yard | Without the megaship | With it |
|---|---|---|
| Gantry Works | 2,371 | 2,371 |
| Foundry Hangar | 2,349 | 2,349 |
| Crescent Slipway | 2,338 | 2,334 |

The accepted hits are behind the Crescent Slipway. Of 578 starts there, each hull
newly hits the megaship from this many:

| Courier | Interceptor | Freighter | Miner | Patrol | Explorer | Raider | Tug | Prospector |
|---|---|---|---|---|---|---|---|---|
| 9 | 6 | 20 | 31 | 6 | 12 | 6 | 10 | 9 |

From 216 to 269 of those starts already hit the station. A new hit can be fatal:
the closing speed reaches 1.29 km/s. How often a real arrival starts there was
not measured.

The corridor, the lines from the Traffic holds and the launch path are clear in
every yard. Tests hold all three.

## Every other staged craft

| Craft | Length | Solid | Reason |
|---|---|---|---|
| Megaship, in a shipyard | 432 m | Yes | |
| Trade carrier | 407 m | Not yet | It would stop docking computer runs at five of the six trade forms |
| Tug with cargo rack | 113 m | No | It moves on a fixed path and cannot avoid a pilot |
| Miner, freighter, tug, interceptor | about 70 to 95 m | No | The same |
| Passenger and freight shuttles | 27 to 30 m | No | Small, and the same |

The trade carrier was tried. Docked runs lost of 2,406, by trade form: a 6, b 6,
c 6, d 3, e 3, f 0. That is the same kind of loss as the megaship's 4, and not much
larger. The difference is the ruling: it covers the megaship. Whether the
carrier becomes solid is a separate decision that nobody has made yet, so it
stays display-only for now.

## Cost

One tick of the player's flight, headless, both arms in one process:

| Distance from the berth | With the megaship | Without |
|---|---|---|
| 0.12 km | 0.018 to 0.023 ms | 0.006 to 0.008 ms |
| 0.4 km | 0.010 to 0.022 ms | 0.006 to 0.017 ms |

## Browser check

Hardware GPU, seed 42, a Courier flying at the berth's centre at 0.1 km/s from
0.3 km away:

| Yard | System | Before | After |
|---|---|---|---|
| Gantry Works | 7 | Passed through the centre, then hit the yard behind it | Stopped 72 m from the centre, 30 damage |
| Foundry Hangar | 8 | Not shown: the first path met the hall roof | Stopped at the stern, 217 m from the centre, 30 damage |
| Crescent Slipway | 1 | Passed through the centre | Stopped 72 m from the centre, 30 damage |

The Foundry path after the change comes in from the stern side. The headless test
flies the same path without the megaship and meets nothing.

Placed at the berth's centre, the Courier flew out of all three with no impact.
The docking computer docked from 4.5 km out and the ship launched again at every
yard with no impact, in the same time with and without the megaship: 85.1 s to
dock, 8.4 s to launch.

Captures and figures are in `seelite-looks/1712/`: `before.json`, `after.json`,
`dock-and-launch.json` and the pictures beside them. The `dock-and-launch` rows
in `after.json` are void: that script had left the page in a state in which the
computer could not fly. The scripts are in `seelite-looks/1712/scripts/`.
