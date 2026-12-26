# A lost freighter far out on its route, and its distress beacon: node #1661

<!-- glossary-ignore: beacon, tow -->

A freighter is now lost somewhere along the cruise it really flew, at least 100,000 km from every station. A pilot in the system who has heard of the loss finds its distress beacon on the Navigation list, selects it and cruises to it. Coming close identifies the ship, as before. A disabled freighter that gets help comes back to life beside the pilot, spools its drive up, flies the rest of its route and delivers when it arrives there.

## Where it lives

- `src/missing-shipment.ts` owns the place. `routeLossPoint` looks at every second of the cruise, keeps those that are clear, and draws one, in domain `SHIPMENT_PLACE` (54). The draw depends on the system seed, the carrier, its instance and the voyage, so asking later gives the same place.
- A saved binding gains the optional mark `enRoute`. A row without it is checked against the old rule, `lossPoint`, and keeps its place. There is no migration.
- `src/incident-resume.ts` flies the rest of the route, through `resumeTrafficFlight` in `src/station-route.ts`, with the same guidance as any other traffic.
- The timeline of a helped freighter gains `arrivesAtS`. The parser flies the route again and refuses any other time.
- `src/long-range-scanner.ts` makes the beacon. It has the ship's contact id, so a selection carries over when the ship is identified.

## Defaults

Default: Draw evenly over the seconds of the cruise, because the ship spends them all under the same risk.
Default: Prefer Machinery for the guided first case, as before, and skip a voyage that has no clear second.
Default: The beacon is received anywhere in the system once the pilot has heard of the loss by report, relay or sweep. This replaces the rule of #1434 that no clue leads to the exact place, by the principal's ruling on this node.
Default: A loss of an older save shows the beacon too, because the pilot's knowledge is the same.
Default: Read a band in millions of km from the star when the loss lies far from every body, 0.2 million km wide for a sweep and 0.6 for a relay.
Default: A repaired ship stands lit and at rest for `JUMP_CHARGE_S`, three seconds, before its cruise, because that is the spool traffic and the pilot's own cruise already use. Its arrival includes them. It stays solid until it leaves, and is no obstacle while it cruises at up to millions of km/s.

## Measured places

`FREIGHTER_SEED=<seed> bun scripts/measure-missing-freighter.ts --places`, galaxy 0, all 256 systems of each seed, first case of each system.

| Seed | Systems with a refinery and a freighter | With an eligible voyage | Nearest station: least | 10% | Median | 90% | Most |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 113 | 113 | 0.13 million km | 1.5 | 14.5 | 69.1 | 382.4 |
| 42 | 105 | 104 | 0.14 million km | 0.6 | 13.5 | 65.8 | 304.5 |
| 47 | 103 | 103 | 0.14 million km | 0.8 | 14.7 | 80.3 | 418.5 |

The old rule had the same 113, 104 and 103 systems, so none lost its case. A whole freighter cruise takes 69 to 79 s at the median and 230 s at most, so the pilot reaches a loss in a few minutes.

`FREIGHTER_SEED=<seed> bun scripts/measure-missing-freighter.ts --arrivals` helps the first and a later case of every system at twelve times over eight hours. Of the 7,680 repaired freighters of the three seeds, all arrive. The longest takes 195 s from the end of the repair, spool included. Working out one arrival took at most 12 ms.

## Limits

- A cruise to the beacon has no detour, as a cruise to any contact that is not a station. A planet in the way ends it, and the pilot flies around.
- After its spool the repaired ship is at cruise speed at once, as all traffic is, so it is out of sight in the next frame. There is no visible turn or slow start.
- The beacon has no sound, by the principal's decision. #1451 adds it. The hail that already plays when a passing ship relays a report is unchanged.
- A saved arrival is checked by flying the route again, so a later change to the cruise law or to `JUMP_CHARGE_S` would refuse a save with a helped freighter under way. The flown voyage in every binding already has that property.
- Distress calls during an attack are #1451. Handing the ship to local flight is #1447.

## Approval

The principal approved the look of the beacon and of the repaired ship on 2026-12-25, and these new words on the same day:

| Text | Where |
| --- | --- |
| Distress beacon | Navigation list, label on the glass, target display |
| BEACON | Kind on the Navigation list and the target display |
| Its distress beacon is on the Navigation list. | Journal, after the lead's text, in the system of the loss |
| 193.4–193.6 million km from ISMACERA | Journal and sweep region (figures and star vary) |
| Far from any station | Panel beside a wreck or disabled ship, for its place |
| Freighters are now lost far out on their routes, and once you hear of a loss its distress beacon is on the Navigation list, so you can select it and fly there. | Public changelog |

## Verification

- `tests/loss-en-route.test.ts` drives the production interfaces: the place and its clearance, one draw per voyage, the beacon before and after hearing, finding and the tow, the spool, the flight, the arrival and the shortage.
- `tests/loss-on-approach-saves.test.ts` loads saves written by the real code of `b2cabbd8` and `03b230ad`: a scheduled and a finished pirate loss, and two disabled freighters before and after help. They load and save unchanged, keep their place and can be finished.
- `npm run probe:one -- distress-beacon` on ANGLE Metal, Apple M5 Pro (seed 47, system 4). The probe moves the clock and records the report itself. It then selects the beacon by its row, cruises, and closes until the ship is identified, for a wreck and for a disabled freighter. The cruises took 60 s, and the last 50 km 196 s. 17 of 17 checks passed.
