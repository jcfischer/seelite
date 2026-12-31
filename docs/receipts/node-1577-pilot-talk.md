# Node #1577: ordinary pilots and stations have something to say

Status: the talk, the reports that ships carry from a station (Q83) and the raider's
demand (T37) are built, in two pull requests.

## What is built

- `src/pilot-topics.ts` holds the approved lines for the freighter, patrol, miner,
  prospector and station. `tests/pilot-talk.test.ts` compares them with §11 of
  `docs/specs/communications.md`, in both directions.
- `src/pilot-voyage.ts` works out which leg a ship is on and when it is in its berth.
  It replays the rest of the leg through the game's own traffic projection.
- `src/pilot-facts.ts` turns a voyage, a load and the public record into answers.
- `src/pilot-news.ts` gives what a ship or a station can pass on: the distress calls a
  ship took on where it docked on this voyage, and the overdue loads.
- `src/pilot-talk.ts` joins them for the game and keeps the last leg's arrival time.
- `src/conversation.ts` has a `news` field on a topic: one line for each kind of
  report, one report for each call, and the plain answer when there is none.

Nothing is saved. Hearing of an overdue load on the radio records the same clue as
hearing it from the refinery or from a passing ship.

## The raider's demand

- `src/encounter.ts` has a `demand` phase between `inbound` and `contest`. Half of the
  raiders on a cruise leg have it, by a draw of its own. The raider holds its offset and
  tries for no lock. Relay defenders, attacks on freighters and traps never ask.
- `src/raider-demand.ts` picks the lot, makes the replies' facts and judges the bluff.
- The `give-cargo` event in `src/holdings.ts` takes the largest lot of at least 5 t that
  the pilot owns, with what it cost. A job's cargo and goods in a shipyard's custody are
  kept elsewhere, so it cannot take them. Goods sold by the kilogram or gram do not count.
- The raider makes no demand, and the contest starts as before, when a warning sounds,
  when the ship has no radio screen, or when the pilot cannot see the right screen.
- Only a warning stops the raider's wait. Looking away does not.
- Ending the call or answering another one is a refusal and gets the raider's answer to
  one. Leaving cruise is a refusal too, and the fight starts at once.
- The raider's last word stays on the screen until it has been read. By then the raider
  is trying for its lock, or is gone.
- Nothing is saved but the hold. A reload drops the raider, as it did before. No reply
  touches the pilot's legal record.

`forceRaider` makes no demand unless its last argument asks for one, so the other probes
meet the raider they met before.

## Changes and gaps a pilot can meet

- "Any distress calls?" now spells its age out, so it says "5 minutes ago" and no
  longer "5m ago" (principal, 2026-12-30). Ages in the Journal, Events, the station
  report and Navigation keep their short form.
- "Any news?" is missing at a refinery whose merchant does not trust the pilot, while
  that refinery waits for a load. The approved lines have no refusal, and the plain
  answer would be false.
- A load is no longer news once its freighter was helped, although it is still late.

## How the answers are held true

- The arrival test flies every sampled leg, local and hauler, outbound and home, and
  finds the ship in the named berth just after the stated time and not just before.
- The good a ship names comes from `trafficManifest`, which a scan and a kill read.
- A load with contraband is always declined. The draw for an honest load is made again
  for each leg, so a ship that answered before may decline now.
- A ship that is disabled, being repaired or calling for help is offered none of these
  topics. A load that is not yet due is never news.
- While an attack runs, a trap and a real call give every ship the same news. The ship
  whose voyage a trap borrows answers like any other.
- A late freighter's call carries its actual time. A ship that left the dock before it
  knows nothing of it.

## Checks

| Check | Command |
| --- | --- |
| Tests | `bun test tests/pilot-talk.test.ts tests/raider-demand.test.ts tests/conversation.test.ts tests/comms-control.test.ts` |
| Mutation | `npm run test:mutation:changed` |
| Browser | `npm run probe:one -- comms --show-output`, with `COMMS_SHOTS=<folder>` for pictures |
| Browser, the demand | `npm run probe:one -- raider-demand --show-output`, with `DEMAND_SHOTS=<folder>` for pictures |

`scripts/probe-comms.mjs` now asks a station for its news twice. It lays out every
approved line with the longest names in the galaxy. At its end it flies to a freighter,
and to a miner, prospector and patrol if one is met, and asks each its questions. It
prints each conversation that was not run because nobody came by. The Mayday that the
freighter passes on is staged: the probe files a report with the station the freighter
left. The headless tests use reports that the game filed itself.
