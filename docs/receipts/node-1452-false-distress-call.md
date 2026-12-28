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
- `armMissingShipment` sets the mark, and only when the game says that the pilot is free to meet it. `endTrap` ends it and restarts the wait for the next incident.
- `Game.springTrap` opens the fight. `stepEncounter` lets the raider wait while the pilot is in cruise or beyond `INTERDICTION_RANGE_KM`, and then turns it on them.
- A save without the mark reads as before. There is no migration.

## When a false call starts

Decided by the principal on 2026-12-27 (S1): a trap takes the place of an attack that is already running when the pilot arrives, at one in four. It keeps that attack's place, start and time left. The attack does not happen: the freighter flies on and there is no shortage. This replaces a start with the next freighter voyage, which would have given the trap away: 67 of 68 real calls are already running when the pilot arrives, and a call from the next voyage would ring later.

The figures in this section and the next were measured at `e758c0fa` with `bun scripts/measure-false-beacon.ts`, over seeds 47, 1 and 1234.

- An attack that has yet to start when the pilot arrives stays real. That is 1 call in 68, and it starts 1755 seconds after arrival. A pilot who hears a call begin that long after arriving can know that it is real.
- The draw belongs to the voyage and is made once. A trap that is drawn for a pilot who is docked or in a fight does not come, and no attack comes in its place. The case stays due.
- No case exists before the pilot arrives, so no station report and no galactic news can speak of it. What the pilot carries from older cases is unchanged.

## How often a call is heard

Node #1719 has since made calls more frequent. The rates in this section are those before it; the new ones are in [its receipt](node-1719-more-distress-calls.md).

The same script prints jumps per call for a pilot who arrives once in each system on the first day: 11 when a case is due at every arrival, and 43 when every case costs the full wait before the next. By seed that is 12 to 44 (47), 9 to 36 (1) and 15 to 53 (1234). Play lies between the two, because a case that nobody hears of does not restart the wait. The principal wants calls to come more often; that is a separate node.

## What differs, and cannot be made the same

- After five minutes without help, a real freighter leaves a wreck. Its beacon stays, the station later files the call as unanswered, and the refinery reports the shortage. A false call's beacon goes out and nothing follows.
- The attacked freighter is missing from its route. The one whose voyage a false call borrows flies on, so a pilot who watches its berth would see it arrive. The call names no ship, so nothing points to it.
- An attack that is running when the pilot arrives has already passed the freighter's scheduled arrival. The refinery is therefore short of the cargo from the start, and is not for a false call. The call names neither the cargo nor the refinery.
- Inside local flight there is no freighter, and nobody says thanks.

## Defaults

Default: The first guided loss, and a loss with another cause, is never a trap. Without a free raider there is no call at all, as before.
Default: A pilot who loads a save from before the arrival and then arrives after the five minutes finds a real wreck, also when the voyage had drawn a trap. Only a running attack can be one. Since node #1719 two in three of these attacks still run, and can be traps.
Default: The raider keeps the slot it was given when the call started. If it was destroyed since, the beacon goes out and nobody is there.
Default: A target set on the beacon moves to the raider, as it moves to the freighter of a real attack.
Default: Flying past beyond `TRAFFIC_DEMATERIALIZE_KM` ends the encounter as an escape.
Default: A conversation that is open when a false call ends says "The signal stopped.", as it does for a freighter that is lost.
Default: The pilot counts as having spoken with the crew after answering the call or hailing the beacon once. A save does not keep this, for a real crew either.

## Verification

- `tests/false-beacon.test.ts`: the draw, the start rule, who gets one, the end, an empty Journal and Board, the comparison of everything a real and a false call show, the station's Mayday, and refused saves.
- `tests/false-beacon-flight.test.ts`: the same comparison through `Game`'s own radio, and the raider's wait, attack and escape.
- `npm run probe:one -- system-sweep`: both calls side by side in the page, a declined lure, an answered one, and two reloads.
