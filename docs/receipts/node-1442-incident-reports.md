# What each station has heard of an attack: node #1442

A freighter's Mayday is now something each station has heard or has not. The pilot's ship carries the report to the next dock under the first station's name and time.

## Where it lives

- `src/incident-reports.ts` owns the reports, the messenger, the galactic news rule and the saved list.
- `advanceTo` records what stations hear. `FreighterIncident.hear` runs the pilot's visit while docked.
- The Board shows the station's own bulletin and the galactic news. A hailed station answers `Any distress calls?`.
- The list is `incidentReports` on the galaxy envelope. It is left out when empty, so older saves read and hash as before. There is no migration.

## Defaults

- A station hears a Mayday within `HAIL_RANGE_KM` (1,000,000 km), the existing radio reach. The crime-witness reach, `DISTRESS_RANGE_KM` (60,000 km), could never apply: a freighter is lost at least `LOSS_CLEARANCE_KM` (100,000 km) from every station. Law is unchanged.
- `bun scripts/measure-missing-freighter.ts --callers` with `FREIGHTER_SEED=47`: 9 of 137 station places are inside `HAIL_RANGE_KM` of an attack.
- Only pirate attacks are called. An accident, a failed drive and a freighter the pilot destroys before the pirates arrive are not.
- A call is unanswered when the incident's outcome is `lost`, dated `INCIDENT_INTERVENTION_S` after the loss.
- The identified messenger is the pilot's ship. It carries only what the station it last docked at heard for itself, and only one dock onward.
- A lost ship, destroyed or ejected from, loses what it was carrying. Stations keep what they hold.
- A save that names a source or holder which is no lawful station is refused.
- A galaxy keeps 48 reports and drops the oldest. A report outlives its incident row.
- Passing ships and personal contacts keep their existing channels: the relayed refinery report and the Comms people list. No passing ship carries a station's report.
- The changelog sentence needs the principal's approval.

## Limits

- A pilot who leaves the system within two minutes of an unheard loss can remove the incident before its stations record that the call went unanswered. They keep the Mayday.

## Verification

- `tests/incident-reports.test.ts`: hearing and out-of-range stations, the visit, a repeat, a save reload, a death, the galactic news, the station radio and refused saves.
- `npm run probe:one -- requests`, GPU: 89/89. Fixture seed 47, system 1, attack at 2141 s, refinery BITIONAN hearing, trade station out of range. The far station showed nothing, BITIONAN showed the unanswered Mayday, and after the visit the far station showed it as `BITIONAN, carried here by your ship`, with its age.
- The visual judgement of the Board line is the principal's.
- After review round 1: `npm test` 11,568 pass, 0 fail; two refusal rows added after that run pass with their file (64/64). `npm run test:mutation:changed`: 366 mutants, no survivors. `npm run probe:one -- requests` passed again, GPU.
