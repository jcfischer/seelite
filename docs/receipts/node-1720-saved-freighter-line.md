# One Journal line for a freighter the pilot saved: node #1720

A freighter whose attacker the pilot fought off leaves one line in Past once it has arrived. It has the age and the style of #1664, and the Board does not show it.

## Where it lives

- `handoffOf` in `src/missing-shipment-handoff.ts` decides what one incident shows. A freighter that got away has a past line once its incident is closed, and only if `pilotStruck` holds.
- `incidentPastLine` in `src/incident-history.ts` owns the words.
- `pilotStruck` in `src/incident-attack.ts` reads the proof from the saved scene of the attack.
- `provokeRaider` in `src/main.ts` sets the mark on every hit the pilot lands on the raider: by gun, missile or hull. A hit that destroys the raider now counts too.

## Who saved it

The row could prove the pilot's part only while the raider was fighting the pilot (`scene.provoked`). That mark is dropped when the pilot goes into cruise or leaves, and a raider destroyed in one blow never had it. The scene therefore gains an optional `struck: true`. The parser refuses any other value. There is no migration.

| How the attack ended | Line |
| --- | --- |
| The pilot destroyed the raider by gun, missile or ramming | yes |
| The raider ran after the pilot hit it | yes |
| The pilot hit the raider and went into cruise, and it later ran or broke off | yes |
| The raider ran or broke off and the pilot never hit it | no |
| The raider hit a planet or a station and the pilot never hit it | no |
| No raider was free, so there was no attack | no, the incident is dropped |
| The freighter was lost | the lines of #1664 |

An older save with `provoked` on its scene counts as a hit, because only a hit by the pilot sets it. Any other older save claims nothing.

## What the line leaves out

The ship's name, its cargo and the refinery. The crew calls itself "Unknown freighter" and says only that it can make port. The line names none of them, and calls the raider "its attacker".

## Defaults

Default: One hit is enough, however the raider then left.
Default: A pilot who also shot at the freighter keeps the line. The saved row does not record that shot, and the line states only that the freighter got away and that the pilot fought off its attacker.
Default: A freighter that got away without the pilot's part leaves no line at all.

## With the false distress calls of #1452

A trap never leaves this line, also when the pilot hits or destroys its raider. `endTrap` drops the whole row before the fight starts, a trap opens no `attackSite`, and the parser refuses a trap that is not still running. `tests/false-beacon-flight.test.ts` flies both cases, and destroys the raider of a real attack beside them, which does leave the line.

## Approved

The principal approved these on 2026-12-27:

- the line "Closed 3 days ago: the freighter got away. You fought off its attacker."
- the changelog sentence "When you fight off a freighter's attacker, your Journal now keeps a line about it."
- one hit on the raider is enough, also for a pilot who shot at the freighter.

The lead compared the picture with the approved line and it matches. The principal has been told of the picture and given its path, and has not commented on it.

## Verification

- `tests/attack-credit.test.ts` runs the shipped flight methods for every row of the table that has a fight, and a save made during it. `tests/saved-freighter-line.test.ts` covers the line before and after the arrival, its age, a save and reload, older saves, a departure and return, and refused marks.
- `tests/false-beacon-flight.test.ts` covers a trap whose raider the pilot hits or destroys.
- `npm run test:mutation:changed` on `16ec295c`, after the merge with `main`, in two shards: 79 + 70 = 149 mutants, no survivors. `src/main.ts` is not mutated by that script.
- The affected headless tests, `tsc`, format, lint, comment lint and launcher wiring pass on `16ec295c`.
- `npm run probe:one -- requests` on `6e106725`, before that merge, GPU: 97/97. It flies an attack, hits the raider until it is gone, and reads the Journal while the freighter is under way, after its arrival and after a page reload, and the Board once docked. An earlier run on `65553838` crashed in the probe itself: a page booted with `?system=` has no save store.
- Picture, outside the repository: `17-saved-freighter-journal.png`.
