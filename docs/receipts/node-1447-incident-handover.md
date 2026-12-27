# A freighter attack that takes time, and passes to local flight and back: node #1447

<!-- glossary-ignore: beacon, tow, slot -->

A later pirate loss is no longer instant. A live raider of the system stops the freighter and attacks it for `INCIDENT_ATTACK_S`. A distress beacon shows at once. A pilot who comes near meets the same two ships in local flight, and can destroy the raider or drive it off. A pilot who leaves gives the fight back as it is.

## Where it lives

- `src/incident-attack.ts` owns the time and the figures of a fight. `src/incident-attack-save.ts` checks a saved attack. `src/incident-attack-place.ts` and `src/incident-attack-pose.ts` own where the freighter is while nobody is near.
- `src/incident-handover.ts` owns who has the incident. Local flight takes it within `TRAFFIC_MATERIALIZE_KM` and the timeline takes it back beyond `TRAFFIC_DEMATERIALIZE_KM`. A disabled freighter uses the same two owners.
- `src/attack-site.ts` opens the fight from the row, paces it and writes it back. `Game` flies it with the existing encounter and traffic engagement.
- The row gains the optional marks `attack` and `clock`. A row without them behaves as before. There is no migration.

## Defaults

Default: The raider fires in passes, so that the local fight lasts about the time that was left. Weapons, hulls and flight are unchanged. A raider that fires whenever it can either kills the freighter early or loses it out of gun range.
Default: An attack that would start with the pilot inside `TRAFFIC_DEMATERIALIZE_KM` of the freighter, or with the freighter on their scanner or in a fight, is cancelled by the rule that already cancelled a loss there. The freighter flies on.
Default: While nobody is near, both ships rest beside the body they were near. Their speed is kept and they have it again when a pilot returns.
Default: Time away wears the freighter by the share of the time that passed, and the raider recharges by the law every ship recharges by.
Default: A raider that the pilot hits turns on the pilot, also after its freighter is gone. It returns to the freighter when the pilot goes into cruise.
Default: A raider whose time is up breaks off when the freighter is out of its gun range, and the freighter goes free. The principal decided this on 2026-12-26. In gun range it keeps firing and can still win. A pilot who leaves before that gives the time that was left back to the timeline.
Default: A freighter that someone other than its raider destroys is not a loss to pirates.
Default: No Journal line is written for a freighter that was saved.

## Measured

`FREIGHTER_SEED=47 bun scripts/measure-missing-freighter.ts --attacks` takes the first later voyage of every system of galaxy 0 that is lost to pirates. All 54 have a raider free to attack. The scheduled arrival is 59 s after the attack begins at the median and 122 s at most, so the shortage starts before the freighter is lost. Flown locally from the start with no pilot in the way, the raider kills all 54, after 298 to 301 s. Firing whenever it can, it kills 17.

## Limits

- Raider and freighter fly at the same top speed, so a raider that was drawn out of gun range does not catch the freighter again. The break-off rule ends that fight, but only once the raider's time is up.
- The crossing probe loads its save by parsing it into the running page. It does not reload the page, which is how a player loads.

## Approval

A pilot who arrives when a freighter is already overdue (#1556) finds the same timed attack. If the attack time has not run out, the attack is still going on; if it has, the freighter was lost at the moment it ran out. `tests/missing-shipment-overdue.test.ts` covers both, and the case without an operational raider. The principal approved this for overdue freighters on 2026-12-26.

The principal approved the changelog sentence and these labels on 2026-12-26. The principal approved the pictures on 2026-12-26: the beacon in Navigation (`beacon-in-navigation.png`), the disabled ship once found (`disabled-ship-found.png`, `disabled-ship-in-navigation.png`) and the raider firing on the freighter (`raider-firing-6.png`). The images are kept outside the repository. The principal also said yes on 2026-12-26 to merging the pull request and closing the node once CI, Sage and the browser checks pass.

| Ship | Target line | Navigation list |
| --- | --- | --- |
| Disabled freighter, found | SHIP · FREIGHTER · DISABLED | SHIP |
| Repaired freighter | SHIP · FREIGHTER · UNKNOWN | SHIP |
| Freighter that got away | SHIP · FREIGHTER · UNKNOWN, cue UNDER WAY | SHIP |
| Freighter under attack, from far away | BEACON | Distress beacon, BEACON |

## Verification

- `tests/incident-handover.test.ts`: both directions twice with a save each way, an approach broken off by a jump, one loss, one raider, refusals and old rows.
- `tests/attack-site.test.ts`: place, heading, speed and condition of both ships across a departure and a return, and the paced fight.
- `tests/attack-flight.test.ts`: `Game`'s own methods for a reset and a death during an attack, a raider that is shot after the kill, and the three outcomes of the break-off rule.
- `traffic-continuity` passed on d5727158, as one of the 6 of 6 probes that `npm run probe:smoke -- --base origin/main --head HEAD` ran there.
