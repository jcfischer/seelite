# Three causes for a lost freighter — node #1443

<!-- glossary-ignore: tow -->

The first lost freighter a pilot hears of in a galaxy stays the guided pirate case of #1431. Every later case draws one cause: piracy, an accident or a failed drive. Piracy leaves a wreck with shot holes and an unidentified attacker. An accident leaves a wreck with a crushed, scraped corner and no recorded attacker. A failure leaves one whole ship, dark and still, with its crew aboard and nothing to scoop. A pilot in the Courier can hail that ship and, inside scoop range, offer help with the repair. The ship then flies its last approach, arrives, and only then delivers its cargo. Without help it is towed home at the end of the salvage window. Every ending writes one dated line in the Journal.

## Where it lives

- `src/incident-cause.ts` owns the weights and the draw. The draw is seeded from the world seed, the system seed, the carrier, its instance and the voyage, in domain `SHIPMENT_CAUSE` (53), which nothing else reads.
- `src/incident-time.ts` owns the clock: when a repaired ship moves (`underWayAtS`), when it arrives (`deliveryDueS`) and when it leaves for good (`adriftEndS`).
- `src/incident-aid.ts` plans what help changes, with the existing `recovery-change` transition, and the `incident-aid` hold event in `src/holdings.ts` is the only writer of it.
- `src/incident-adrift.ts` poses the disabled and the repaired ship. `src/hull-traces.ts` marks the two kinds of wreck.
- A saved row gains an optional `cause`, and its timeline an optional `aidAtS` and two more outcomes, `recovered` and `towed`. A row without a cause is a pirate attack, as every existing row is. There is no migration.

## Defaults

Default: The guided case is the first case the pilot hears of in a galaxy, because `shipmentCadence` already records exactly that.
Default: Take the earliest real arrival for a later case, whatever it carries, because the node asks for the earliest candidate and the guided case alone prefers Machinery.
Default: Weigh an accident and a failure one each, and piracy one plus route risk plus cargo value, each from 0 to 1, because the node states these weights.
Default: Offer help only for a failure, because the other two causes leave nobody aboard to answer.
Default: Measure scoop range from the hull's bounding sphere and require a fitted scoop, because the ship's centre lies deeper inside it than a scoop reaches.
Default: The repair takes 20 minutes and the last approach 60 seconds, because no existing figure covers a repair with help.
Default: Help costs nothing and pays nothing, because `docs/specs/communications.md` allows no conversation effect that pays credits.
Default: Apply the shortage at the scheduled arrival and relieve it at the real one, because a delivery may not be credited before arrival.
Default: Tow the ship eight hours after the loss or after the shortage starts, whichever the salvage window already uses, because the node ends a failure at the end of that window. A tow delivers no cargo.
Default: A failure ends in its tow even when nobody heard of it, because its crew is alive and its carrier must fly again.
Default: Up to three incidents may be open in a galaxy, because the ruling on #1551 replaced this node's assumption of one.

## Limits

- The radio works only in the Courier, so help by hail is not available in another ship.
- A disabled ship leaves the sky at its tow time even when the pilot is beside it. Handing it to local flight is #1447.
- A repaired ship leaves the sky at the mouth of its station's corridor and flies again from its next departure.
- Identifying a disabled ship still counts as a wreck found on the exploration ladder, as every identified hull does.

## Measured voyages

`bun scripts/measure-missing-freighter.ts` (world seed 47, galaxy 0) now prints `incidentCauses`: the first later voyage for each cause.

| Cause | System | Voyage | Lost at | Weights: piracy, accident, failure | Hull | Read late, heard |
| --- | --- | --- | --- | --- | --- | --- |
| Piracy | 0 | `0:station-trade/traffic-00`, 0, 4 t of Textiles | 301.6 s | 1.86, 1, 1 | Attack traces, three containers | Lost, closed at 29,102 s |
| Failure | 18 | `18:station-trade/traffic-00`, 0, 13 t of Food | 674.9 s | 1.59, 1, 1 | Whole, no containers | Towed at 29,475 s |
| Accident | 24 | `24:station-trade/traffic-00`, 0, 13 t of Textiles | 202.4 s | 2.02, 1, 1 | Collision traces, three containers | Lost, closed at 29,002 s |

In each row the loss read 20 s after it happened, read only after its end, and read by a pilot who never heard of it is the same loss. Arming the voyage again gives the same row, a reload keeps the row, and a save made before the end and played on gives the same whole world as the unbroken run. With help at 695 s the failure arrives at 1,955 s and delivers its 13 t. One second earlier it has no outcome, and a second offer is refused.

## Verification

- `bun test --timeout=60000 tests/incident-causes.test.ts`: 54 passed. It drives the production interfaces: the later draw and a guided control, the three outcomes, help accepted, refused and repeated, a save between the offer and the arrival, small steps against one long step, and malformed saved rows refused one by one.
- Every test file that names a changed area, on the head merged with `origin/main`: 7,035 passed, none failed.
- `MUTATION_CONCURRENCY=6 npm run test:mutation:changed`: 25 production files. Two files kept survivors, `src/missing-shipment-state.ts` one and `src/world-state.ts` six. The one was a test with an invalid claim, corrected and then shown red by the same change made by hand. The six were guards that a delivery cannot reach, and they are gone. The final figures are the `mutation-changed` jobs in CI. One of those jobs later ran out of time, because the incident tests searched systems whose cause they already had. They now name three systems, and `tests/timings.json` holds the measured times of the slow ones, so each mutant runs only the quick tests and the listed pairings.
- `npm run probe:one -- incident-causes`: 15 of 15 checks on ANGLE Metal, Apple M5 Pro. The new probe meets all three hulls in the running game (seed 47, system 4), hails the wreck and the disabled ship, offers help from the Comms page, and follows the repaired ship to its dated delivery. It moves the clock and the ship; it does not fly there.
- The repaired ship's course was swept over 16 failures of seeds 42 and 47 in 600 steps each. The first course dipped to 3.1 km from one station. It now turns about the station and never comes nearer than its corridor opens, and a test holds that case.

Pictures of the shot holes, the crushed corner, the disabled ship, the offer and the repaired ship were taken from the running game by the same probe (`CAUSES_SHOTS=<directory>`). They are not committed. The crushed corner was redrawn after the principal's first look. Its streaks were scrape paint, on panels that were moved in the shader with their old normals and too few vertices to bend. `src/hull-crush.ts` now splits the panels, crushes and folds them, and turns the normals with them. In the headless test, three quarters of the normals are within 0.07 rad of their folded faces, against 0.40 rad when the normals stay behind. The shot holes, the redrawn corner, the brighter disabled ship, the repaired ship and all the words are approved.

A disabled ship keeps half of its paint, where a wreck keeps 28%. A repaired ship is the live ship again, with all its paint and its lamps on. Once it is found, the target label and the target panel show the ship's own name, from the same source as the call. The Comms page lists that ship under "In range", once and at its distance. It does not list the two kinds of wreck.

## Longest frame when a loss happens

The hull is built in the first drawn frame in which the system holds a loss: at the moment of the loss, or on entering the system. Distance plays no part. Finding the shot holes or crushing the corner in that frame froze the game, so the dark hull now stands at once and the marks follow in the 4 ms install slices. The marks and the crushed geometry are the same numbers as before.

Median of the longest frame in ms (largest in brackets), three fresh pages each, ANGLE Metal, Apple M5 Pro, development server, seed 47, system 4. The clock runs through the loss by itself, with the ship far away.

| Cause | origin/main | All in one frame | In slices | Marks ready after |
| --- | --- | --- | --- | --- |
| Piracy | 187 (194) | 592 (646) | 180 (184) | 0.4 s |
| Accident | none | 598 (749) | 189 (206) | 1.2 s |
| Failure | none | 188 (193) | 195 (207) | none needed |

Main has one cause, the guided pirate case. Putting the marks on costs one more frame of 43 to 67 ms. Not measured: a real jump into a system that already holds a loss, the production build, and any other machine.
