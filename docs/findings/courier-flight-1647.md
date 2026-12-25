# Flight trials for the 35.1 m Courier

The [36 measurements](courier-flight-1647.csv) cover each dry hull before
the resize at 4e2efbb3, with preserved handling, and with a direct length
recalculation. Rates are degrees per second. Angular accelerations are radians
per second squared. Moments of inertia use tonnes times metres squared.
The two time constants describe assisted angular damping and lateral drift.

## Recommendation

Keep the twelve solved tables on ce95f4bc. The 35.1 m Courier changed its
moment arms and inertia. Its yaw inertia fell from 30,260 to 11,280 t m².
The smaller attitude jets already compensate. Holding dry mass and engine
thrust fixed also keeps braking, strafe, power equipment and cargo capacity
intact. Changing the other hulls would alter combat and traffic without any
change to their geometry.

The prior tuning yields a common gain of 3 × 0.0575 / 2 = 0.08625 for
angular acceleration divided by linear acceleration per unit length.
The preserved solver treats that historical measurement as the fleet
calibration. The Courier is the pilot reference at 3 rad/s². Its geometry
enters the vent solve through inertia and arm length. The constant
`PRE_RESIZE_FLEET_TURN_GAIN_RAD` retains the old 57.5 m calibration for the
other eleven ships. A future resize of the Courier will no longer rescale
their targets. All twelve sets of shares match at six
significant figures. The game, traffic identifiers and save format stay
unchanged.

## Direct recalculation

Using 3 × 0.0351 / 2 = 0.05265 for every hull reduces the other eleven
ships’ angular acceleration and assisted peak rates by 38.96%. Their
damping times grow by 63.82%. The Courier overtakes the Interceptor,
Patrol and Raider in turns. The Miner needs 29.61 s of avoidance lookahead
instead of 23.1 s, leaving just 39 km of margin at the test speed of
100 km/s in a 3,000 km scan. A refinery A gun run with assist off falls
to zero firing time. In a separate tracked duel, firing time falls below
the 26% minimum at 23.31%.

Each trial ran 402 shared tests and one calibration-specific check.
The preserved calibration passed all 403. The direct calculation failed
seven shared tests. They cover the Tug’s roll stop, fleet
agility order, three avoidance measurements, the refinery gun run and
the tracked duel. The latter two expose combat regressions. Changes to
the recorded measurements alone need not imply worse play.

## Matched controls and loading

From rest, call stepAngular at 60 Hz for 480 steps. Apply full positive yaw
for 120 steps, then zero command. Integrate the returned yaw rate after
each step. Compare assist on and off with intact vents and zero impulse.
At release the assisted Interceptor has turned 123.62° versus 75.46° on
the direct calculation. The Courier reaches 95.83° in both. The freighter,
explorer, tug and prospector keep their existing relative handling. The
carrier, dreadnought and Voyager retain slow capital turns.

The Courier’s bounding volume falls from 28,924.8 to 6,626.88 m³. At
60 t dry this gives 9.05 t per 1,000 m³. This is a box density, not a
material measurement. Matching the old density would imply 13.75 t dry
and 27.49 MN for the same unloaded acceleration. With 20 t of cargo and
no equipment that would give 0.81 km/s² versus 1.50 today. Such a change
would also affect momentum and fit sensitivity. This study leaves the
60 t dry mass and 120 MN engine in place. It makes no change to power
draw or pricing.

## Reproduction

Run the following commands from the game checkout. To reproduce the
rejected case in an isolated checkout, substitute 0.05265 for
`PRE_RESIZE_FLEET_TURN_GAIN_RAD` and copy each solved attitude share into the corresponding hull row
before running the tests. In the smaller Courier test in tests/vents.test.ts,
replace the measured targets with 3 × (thrustMN / massT / lengthKm) /
(2 / 0.0351) for each hull. Keep the relative tolerance of 0.00001.
Use fresh processes so cached vent loads
come from the selected tables.

```sh
bun scripts/measure-vent-shares.ts
bun test --timeout=120000 tests/{vents,vent-placement,hull,sim,flight-controls,computer-flight,docking-computer,combat-enemy-avoidance,combat-prototype,traffic-engagement,traffic-authority-pin,traffic-continuity,station-traffic,save-restore-model,save-envelope}.test.ts
```
