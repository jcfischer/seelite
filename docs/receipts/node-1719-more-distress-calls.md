# Attacks still running when the pilot arrives: node #1719

<!-- glossary-ignore: beacon, slot -->

## The principal's choice, 2026-12-28

Of the later pirate attacks that would be over when the pilot arrives, two in three still run, because their freighter left late. The attack keeps its length, the wait between incidents stays, and accidents, failures and the guided first case are as before.

## The rule

`src/late-departure.ts` owns it: the share `LATE_SHARE`, the least time left `LEAST_LEFT_S`, and the two draws, each with its own seed domain (`SHIPMENT_LATE`, `SHIPMENT_LATE_AGE`).

1. The search on arrival picks a voyage as before. If its attack still runs or has yet to start, nothing changes.
2. If the attack would be over, one draw of the voyage decides whether the freighter left late, and one decides how long it has been under attack. At least a minute is left.
3. The voyage, ship, cargo, cause, raider and trap draw are those of the scheduled voyage. Every time of it moves by the same delay, `binding.lateS`, and the flown route is the replay of that later voyage.
4. The place is the drawn second of the route, checked again at the later time. If it is too near a station or inside a body then, the case stays as it was: an old wreck.

The same voyage gives the same answer whenever the pilot arrives: late or not, trap or not, and the same time left. A freighter that was seen at or after its planned departure is not moved, and neither is one that was due to leave while the pilot was still in the system.

## What was checked for contradictions

- Traffic: a real attack takes the ship off its route at the later time, as before. It flies its schedule again after a rescue, from the next departure after it arrived. The flights its schedule had between the planned and the late departure did not happen, as after any loss. The ship of a pilot who saw one of them is not moved.
- Sightings: the scanner's sightings, the ship's own record and the pilot's last departure from the system are compared with the planned departure, in the search and again when the incident starts. A contact in view at that moment makes the game search again, as before.
- Berth: no text or picture names a planned departure. The late ship is not at its berth while it is under attack.
- Station notices and galactic news: they are filed at the later time of the attack. No incident exists before the pilot arrives, so there is none from the scheduled time.
- The refinery's expected arrival: the shortage, the overdue report and its age start at the later arrival. For some late voyages that is after the pilot arrives.
- Prices: the shortage enters the refinery's market at that later arrival.
- A wreck lies where the later voyage was stopped. The place of an attacked freighter was remembered by voyage alone, and is now remembered by voyage and time.
- A trap: the freighter whose voyage it borrows flies on, as it did before. The measuring script prints where that ship is on arrival. The call names no ship.

## Figures

Printed by `bun scripts/measure-call-rates.ts` at `f75dbf94`, for one arrival in each of the 256 systems, on the first day, with a case due. The script calls the game's own search and choice.

| | Before | After |
|---|---|---|
| Attack running on arrival, seeds 47, 1 and 1234 together | 67 of 148 (45%) | 128 of 148 (86%) |
| Seed 47 | 21 of 51 (41%) | 38 of 51 (75%) |
| Seed 1 | 29 of 61 (48%) | 56 of 61 (92%) |
| Seed 1234 | 17 of 36 (47%) | 34 of 36 (94%) |
| Jumps per call, all seeds | 11 to 43 | 6 to 23 |
| Jumps per call, seed 47 | 12 to 44 | 7 to 25 |
| Jumps per call, seed 1 | 9 to 36 | 5 to 19 |
| Jumps per call, seed 1234 | 15 to 53 | 8 to 26 |
| Jumps per trap, all seeds | 46 to 174 | 24 to 91 |
| Jumps per trap, seed 47 | 49 to 186 | 27 to 103 |
| Jumps per trap, seed 1 | 35 to 144 | 18 to 75 |
| Jumps per trap, seed 1234 | 60 to 210 | 30 to 105 |
| Traps drawn among running attacks | 13 of 67 (19%) | 29 of 128 (23%) |
| Median time left on arrival | 119 s | 144 s |
| Reached by a pilot who leaves at once | 87% | 92% |
| Reached by a pilot who leaves 30 s late | 73% | 83% |

The lower number of jumps is for a case due at every arrival, the higher one for the full wait after every case. Jumps per trap use the share of one in four, not the traps that these samples happened to draw.

The rule expects 82% running. This sample shows 86% because 61 of its 80 finished attacks drew a late departure, where two thirds are 53. The draw itself is fair: `tests/late-departure.test.ts` holds it to the share over 400 voyages.

### Lost freighters, shortages and rescues

For the 148 pirate cases of the three seeds, with one in four running attacks a trap:

| | Before | After |
|---|---|---|
| Real attacks a pilot can reach in time | 43.5 | 88.5 |
| Freighters lost if the pilot never helps | 131.3 | 116 |
| Refineries already short on arrival | 130.3 | 101.5 |
| Old pirate wrecks on arrival | 80 | 19 |

Fewer freighters are lost because more of the cases are traps, and a trap loses no freighter. More can be rescued, and fewer old pirate wrecks are left to find. Wrecks from accidents stay as frequent as before.

### The freighter a trap borrows

| Where its schedule has it on arrival | On schedule, 67 | Late, 61 |
|---|---|---|
| At a station | 25 | 22 |
| Near a station, leaving or arriving | 41 | 30 |
| On its cruise | 1 | 9 |

In both cases the ship flies while the call says a freighter is under attack. A late one is more often on its way between two stations, on a later voyage. The call names neither ship nor route, so this gives nothing away that it did not before.

### Cost on arrival

The choice runs in the thread of the search, `src/missing-shipment.worker.ts`, and not on the main thread. Checking the later place is one replay: 8.1 ms at worst in the script's run. The search before it is unchanged and took 4.0 s at worst in that run, with three seeds side by side and the mutation check running on the same machine.

## Saves

`binding.lateS` is the one new field, and it is optional. The save check flies the scheduled voyage again, moves it by `lateS` and compares every time. It also requires that the scheduled attack was over, that the later one ran when the pilot arrived, that the place is clear and that the case is an attack. A save without the field loads and runs as before. There is no migration.

## Defaults

Default: Only the drawn second of the route is tried at the later time. No other second is searched. In the sample above it was clear for all 61 voyages that drew a late departure. Other arrival times can find it blocked, and `tests/late-departure.test.ts` holds one such case.
Default: A late trap that is drawn for a pilot who is docked or in a fight does not come, as before.
Default: After a save is loaded, the search looks only ahead until the next arrival, as before.

## Verification

- `tests/late-departure.test.ts`: the draws, the moved voyage, who is not moved, sightings, leaving and returning, reloads, other arrival times, the thread, and refused saves.
- `tests/false-beacon.test.ts`: the comparison of a real and a false call, on schedule and late.
- `tests/incident-attack-save.test.ts`: its refused saves now fail for their own rule and not for the checksum.
