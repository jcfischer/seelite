# A distress call that is a pirate's lure: node #1452

<!-- glossary-ignore: beacon, slot -->

Some freighter attacks that a pilot hears about are not attacks. The call, the voice and the Distress beacon are those of a real freighter. Where the beacon was there is one raider and no freighter.

## The principal's decision, 2026-12-27

The false call carries no clue. "The whole event list with all freighters is too much. I think it's ok if there's no clue that it's a trap - makes game play a bit more dependent on luck but that's ok". This replaces the node's criteria about identical timing, the departure that does not match, the explorer's hint, a discrepancy that can be verified, and telling the two calls apart. The other criteria stand.

- The rate is one in four, `TRAP_SHARE` in `src/false-beacon.ts`.
- `We're still here. Please hurry.` is approved, and a real crew says it too.

## Where it lives

- `src/false-beacon.ts` owns the rate and the draw. `drawTrap` holds the start rule: the attack must be running at that moment. The draw has its own seed domain, `SHIPMENT_TRAP`.
- The false call is an ordinary attacked row of `missingShipments` with the mark `attack.trap`. The call, the hail, the beacon, Events, the stations' Mayday and the clock therefore run the code of a real attack.
- `armMissingShipment` sets the mark, and only when the game says that the pilot is in flight. `endTrap` ends it and restarts the wait for the next incident.
- `Game.springTrap` opens the fight. `stepEncounter` lets the raider wait while the pilot is in cruise or beyond `INTERDICTION_RANGE_KM`, and then turns it on them.
- A save without the mark reads as before. There is no migration.

## Open: when a false call starts

The approved rule was to start with the next freighter voyage. `FREIGHTER_SEED=<seed> bun scripts/measure-false-beacon.ts` showed that this gives the trap away. Over seeds 47, 1 and 1234 together, 67 of 68 real calls were already running when the pilot arrived, and a call from the next voyage came minutes later. The build therefore uses the attack that is already running on arrival, which keeps its start and the time it has left. This is a proposal and waits for the principal's yes.

## What differs, and cannot be made the same

- After five minutes without help, a real freighter leaves a wreck. Its beacon stays, the station later files the call as unanswered, and the refinery reports the shortage. A false call's beacon goes out and nothing follows.
- The attacked freighter is missing from its route. The one whose voyage a false call borrows flies on, so a pilot who watches its berth would see it arrive. The call names no ship, so nothing points to it.
- A real cargo is missed at its scheduled arrival, which can fall inside the five minutes. The refinery's price moves then, and does not for a false call.
- Inside local flight there is no freighter, and nobody says thanks.

## Defaults

Default: The first guided loss, and a loss with another cause, is never a trap. Without a free raider there is no call at all, as before.
Default: When the pilot is not in flight on arrival, or is already in a fight, the attack is real.
Default: The raider keeps the slot it was given when the call started. If it was destroyed since, the beacon goes out and nobody is there.
Default: A target set on the beacon moves to the raider, as it moves to the freighter of a real attack.
Default: Flying past beyond `TRAFFIC_DEMATERIALIZE_KM` ends the encounter as an escape.
Default: A conversation that is open when a false call ends says "The signal stopped.", as it does for a freighter that is lost.
Default: The pilot counts as having spoken with the crew after answering the call or hailing the beacon once. A save does not keep this, for a real crew either.

## Verification

- `tests/false-beacon.test.ts`: the draw, the start rule, who gets one, the end, the comparison of everything a real and a false call show, the station's Mayday, and refused saves.
- `tests/false-beacon-flight.test.ts`: the same comparison through `Game`'s own radio, and the raider's wait, attack and escape.
- `npm run probe:one -- system-sweep`: both calls side by side in the page, a declined lure, an answered one, and two reloads.
