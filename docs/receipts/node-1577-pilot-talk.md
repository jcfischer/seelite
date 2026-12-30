# Node #1577: ordinary pilots and stations have something to say

Status: the talk is built. The reports that ships carry from a station (Q83) and the
raider's demand are not built. The browser probe has not run on this branch yet.

## What is built

- `src/pilot-topics.ts` holds the approved lines for the freighter, patrol, miner,
  prospector and station. `tests/pilot-talk.test.ts` compares them with §11 of
  `docs/specs/communications.md`, in both directions.
- `src/pilot-voyage.ts` works out which leg a ship is on and when it is in its berth.
  It replays the rest of the leg through the game's own traffic projection.
- `src/pilot-facts.ts` turns a voyage, a load and the public record into answers.
- `src/pilot-news.ts` gives the overdue loads that a local pilot or a refinery knows.
- `src/pilot-talk.ts` joins them for the game and keeps the last leg's arrival time.
- `src/conversation.ts` has a `news` field on a topic: one line for each kind of
  report, one report for each call, and the plain answer when there is none.

Nothing is saved. Hearing of an overdue load on the radio records the same clue as
hearing it from the refinery or from a passing ship.

## How the answers are held true

- The arrival test flies every sampled leg, local and hauler, outbound and home, and
  finds the ship in the named berth just after the stated time and not just before.
- The good a ship names comes from `trafficManifest`, which a scan and a kill read.
- A load with contraband is always declined. The draw for an honest load is made again
  for each leg, so a ship that answered before may decline now.
- A ship that is disabled, being repaired or calling for help is offered none of these
  topics. A false distress call and a load that is not yet due are never news.

## Checks

| Check | Command |
| --- | --- |
| Tests | `bun test tests/pilot-talk.test.ts tests/conversation.test.ts tests/comms-control.test.ts` |
| Mutation | `npm run test:mutation:changed` |
| Browser | `npm run probe:one -- comms --show-output`, with `COMMS_SHOTS=<folder>` for pictures |

`scripts/probe-comms.mjs` now asks a station for its news twice, and talks to a
freighter, and to a miner, prospector and patrol if one is met.
