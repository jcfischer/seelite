# A freighter attack the pilot can stop or cause: node #1451

<!-- glossary-ignore: beacon, tow, slot -->

A freighter under attack calls the pilot for help, once, anywhere in the system. The pilot can destroy the raider and the freighter flies on, or destroy the freighter and be charged for it. A freighter the pilot destroys leaves the same wreck and shortage as one the pirates destroy. The refinery makes no report of it, because a pilot close enough to shoot the freighter identifies its wreck at once.

## Where it lives

- `src/shot-freighter.ts` writes the pilot's kill into the incident. `stoppedAtS` in `src/incident-attack.ts` says when a freighter stopped flying its route, because a pilot can destroy it before the raider reaches it.
- `src/distress-call.ts` owns who calls, when a call is due, where the caller is and when the beacon sounds. The words are `DISTRESS_LINES` in `src/pilot-lines.ts`.
- `CommsControl.distress` rings the Courier, or writes the first line in the prompt line of a ship without the radio screen. `CommsControl.transmit` says the crew's last line.
- `Game.stepDistress` rings the call and sounds the selected beacon.
- The saved `attack` gains two optional marks, `byPilot` and `called`. A save without them reads as before. There is no migration.

## The principal's decisions, 2026-12-26

- Q40: the call reaches the whole system. Stations still report a crime only within `DISTRESS_RANGE_KM`, because they must see who fired.
- Q41: the attack stays at `INCIDENT_ATTACK_S`.
- Q42: one call, when the attack starts or when the pilot enters the system during it. Only the Courier can answer. The caller is "Unknown freighter". The three lines are approved as they stand in the code.
- Q43: sound A, with the call and then at an interval while the beacon is the target.
- Q44: the freighter leaves the same wreck when the pilot destroys it. Its captain can be rescued, and does not pay the pilot who shot them down.
- Q45: the same holds before the pirates reach it.
- Q46: the changelog sentence.

## Defaults

Default: A call that cannot ring yet waits. That is while the pilot is docked, dead, in witchspace or in the opening, while the Courier's radio screen loads, and while three calls already wait. It rings when it can, if the attack is still on.
Default: A crew does not call or thank a pilot who has shot at it.
Default: The Mayday and the thanks are also written to Events, in every ship.
Default: Any selected Distress beacon sounds, also after the ship is lost and before it is identified.
Default: The crew can be hailed through the beacon while the attack lasts, and says the same two lines.
Default: `Follow our beacon. Please hurry.` is also what the crew says when the pilot ends the call. No new words were needed.
Default: The tonne tethered to the wreck comes out of the cargo that drifts free, so the hold is not paid out twice.
Default: A pilot close enough to shoot the freighter identifies its wreck at once. The refinery then makes no report to them, by the existing rule for a wreck that is already found. The shortage is the same.
Default: On the Comms screen, the distance moves under the name when both do not fit on one line and there are fewer than three replies. "Unknown freighter" was cut off before.
Default: No credit is given for the kill of the freighter by a pirate, and no new law was added. The charge is the existing one.

## Measured

`FREIGHTER_SEED=47 bun scripts/measure-missing-freighter.ts --callers` takes the first later voyage of every system of galaxy 0 that is lost to pirates. None of the 54 attacks has a station within `DISTRESS_RANGE_KM`. The cruise from the arrival point takes 58 s at the median and 138 s at most, so every attack can be reached in time from there.

## Limits

- A save made while a call is waiting or a conversation is open does not keep the conversation. The call is marked as made, so it does not come again.
- The probe advances the market from a save to a common time. It does not fly a pilot to the refinery.

## Verification

- `tests/shot-freighter.test.ts`: the pilot's kill during and before the attack, a system left early, and a table of refused saves.
- `tests/intercept-freighter.test.ts`: the three endings through `Game`'s own methods, partial fights across a save, the charge, the wreck, the shortage, the report and the refused payment.
- `tests/distress-call.test.ts` and `tests/distress-flight.test.ts`: one call, also across a save, wrong types refused, what holds a call back, both kinds of ship, the thanks and the beacon's sound.
- `npm run probe:one -- traffic-engagement` flies `scripts/lib/freighter-intercept.mjs` on seed 47, system 4, to three endings with the shipped guns:

| | Pilot destroys the raider | Pilot destroys the freighter | Pilot stays away |
| --- | --- | --- | --- |
| Incident | freed, crew says thanks | lost, by the pilot | lost, by the raider |
| Its cargo of 13 t of Machinery | flies on | 12 t adrift, 1 t on the wreck | on the wreck |
| Legal heat | 0 | 39.8, with one charge line | 0 |
| Stations that witnessed it | none | none | none |
| Refinery short of Machinery, at one common time | 0 t | 9.50 t | 9.50 t |
| Refinery report | none | none, the wreck is already identified | one |

38 of 38 checks passed on the change set of this receipt. The probe also reads the call, the two lines and the thanks off the Courier radio screen, and checks the interval of the beacon.
- `npm run probe:one -- audio-cues` passed on 9a24e48d, with a band for the `distress` cue.
- `game-distress-call-and-beacon.wav` and `game-distress-call.png` were recorded from the running game and are kept outside the repository.
