# Node #1577: ordinary pilots and stations have something to say

Status: the talk and the reports that ships carry from a station (Q83) are built. The
raider's demand is a second pull request.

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
| Tests | `bun test tests/pilot-talk.test.ts tests/conversation.test.ts tests/comms-control.test.ts` |
| Mutation | `npm run test:mutation:changed` |
| Browser | `npm run probe:one -- comms --show-output`, with `COMMS_SHOTS=<folder>` for pictures |

`scripts/probe-comms.mjs` now asks a station for its news twice. It lays out every
approved line with the longest names in the galaxy. At its end it flies to a freighter,
and to a miner, prospector and patrol if one is met, and asks each its questions. It
prints each conversation that was not run because nobody came by. The Mayday that the
freighter passes on is staged: the probe files a report with the station the freighter
left. The headless tests use reports that the game filed itself.
