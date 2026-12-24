---
name: verify-save-restore
description: Model-check Seelite's save, checkpoint and death-restore path. Use before merging any change to src/save-store.ts (flush, markDirty, run, commit, adoption, read-back, revertToLastDocked, checkpointFor), src/death-checkpoint.ts, holdingsAfterDeath or commanderAfterDeath in src/holdings.ts, src/station-commit.ts, or the Game's dock, launch, refinery commit or death wiring in src/main.ts; and when tests/save-restore-model.test.ts goes red.
---

# Verify the save and death-restore path

`tests/save-restore-model.test.ts` is an explicit-state, breadth-first model checker. It drives the **real** `SaveStore` over a fake IndexedDB whose every write and read stays pending until an event settles it, and it tries every order of the events below within fixed bounds. No TLA+ toolchain: it is TypeScript under bun, so it runs in the unit tier and in CI's shards. The search itself is `exploreBreadthFirst` (`tests/helpers/model-check.ts`), shared with `verify-docking`.

## The six promises

| Invariant | Promise | Harm when broken |
| --- | --- | --- |
| `death-restores-launch` | A death restores the commander as it launched (credits, `txSeq`, `dockedAt`). Two exceptions: a dock or undock flush failed, and the model checks the store then holds a `lastDocked` fault for the badge; or the death's own read or write failed, which leaves the ship destroyed and the Commander overlay naming the error. | A pilot loses what they bought at the dock, or wakes in flight. |
| `purchase-kept` | A commit's adoption keeps every purchase made since its candidate was taken: the till refuses (`commit-pending`) while `refinerySaving` or `SaveStore.commitUnsettled` is true. | A market purchase made while a refinery commit settles is refunded and its cargo removed when the commit lands (#1370). |
| `settlement-kept` | A commit's adoption keeps the pay of every request reported since its candidate was taken: `requestCommitRefusal` refuses the press under the same rule. | A job reported while a refinery commit settles stays completed and its pay is gone (#1597). |
| `committed-once` | Every record that lands carries the fees of exactly the transactions its `txSeq` names, never fewer than live has adopted; adoption steps `txSeq` by one; a reload never boots below a transaction reported committed. | A refinery fee is refunded by a death or reload while the custody survives, or charged twice. |
| `uncertain-blocks-commits` | While a commit is uncertain, `commit` refuses and no write carries that transaction's `txSeq` or later. | A blind retry writes twice what already landed, or the refusal never lifts. |
| `never-docked-checkpoint` | A death before the first dock wakes a commander docked somewhere (`firstCheckpoint`), not an error. | A first-life death opens a fault overlay instead of the start station. |

## Run it

```bash
bun test tests/save-restore-model.test.ts                      # unit profiles, about 25 s
SAVE_MODEL_DEEP=1 bun test tests/save-restore-model.test.ts    # wider bounds, about five minutes; run on any change to commit or flush
```

Each profile also asserts that its paths reached the cases the invariants guard (a launch restore, a first-life restore, a committed transaction, an uncertain commit, a refused commit, a reload, a purchase or a report held during a commit, as its bounds allow), from `ModelResult.observed`. A zero there means a private field or an API the checker reads has moved and a check went quiet; it fails rather than passing.

The profiles and their bounds are `UNIT_PROFILES` and `DEEP_PROFILES` in `tests/helpers/save-restore-model.ts`. Each bound caps one event per path: docks, buys, settles, commits, reloads, write failures, read failures and lost acknowledgements.

## The events, in the code's terms

| Event | What the model does | Mirrors |
| --- | --- | --- |
| `dock` | sets `dockedAt` and banks the station into `ladders.visited`, `markDirty`, `flush("dock")` unawaited | `Game` dock path, `saveFlush` (`src/main.ts`) |
| `buy` | asks the real `transactAtStation` with `commitPending` as the Game passes it; when it accepts, debits credits (`changeCash` when it exists), `markDirty` | a market purchase, `transactStation` over `consoleInput` |
| `settle` | asks the real `requestCommitRefusal` with the commit-pending answer as the Game passes it; when it lets the press through, credits the pay, `markDirty` | a Requests report, `actOnRequest` |
| `commit` | `store.commit` with a fee op, `checkpoint` from `dockedAt`, adopting the committed commander state and `txSeq` | `collectRefinery` / refinery submission |
| `undock` | `markDirty`, `flush("undock")` with `dockedAt` still set | `launch()`; blocked while a commit can still adopt, as `StationCommits.pending` blocks it |
| `cross` | clears `dockedAt`, `markDirty` | the outward crossing after launch |
| `debounce-fire`, `commit-timeout` | fire the scheduler's `SAVE_DEBOUNCE_MS` or `SAVE_COMMIT_TIMEOUT_MS` timer | the injected `Scheduler` |
| `write-ok`, `write-fail`, `write-lands-ack-lost` | settle the oldest pending `writeMany`; the last stores the rows and keeps the promise pending | an IndexedDB transaction |
| `read-back`, `read-fail` | settle the oldest pending `read` with the bytes it captured when it started | a read transaction |
| `death` | `revertToLastDocked({ permadeath: false }, "destroyed")`, only while flying or launching | `game.onDeath` |
| `reload` | only with no write or read pending: a new `SaveStore` over the same disk, booting `live` | a page reload |

## Reading a red

The failure prints the invariant, one sentence, and the shortest numbered event sequence that breaks it, for example:

```text
death-restores-launch: the death restored {"credits":100,"txSeq":0,"dockedAt":null} but the commander launched as {"credits":100,"txSeq":0,"dockedAt":"3:station-trade"}
  1. dock
  2. undock
  3. cross
  4. write-ok
  5. write-ok
  6. death
  7. read-back
  8. write-ok
```

Read it as a story: the dock flush is still writing when the pilot launches and crosses out; the queued launch checkpoint is serialized after the crossing, so `lastDocked` says "in flight".

Then decide which it is:

1. **A real bug** when the sequence is one the game can produce. Check each step against the Mirrors column: does `src/main.ts` allow that event in that phase? If yes, fix the code, not the model, and keep the red as the regression proof.
2. **A modeling error** when a step is impossible in the game (the model let an event through that `Game` guards) or the expected value is wrong for an intended change. Fix the event's `enabled` or the reference (`launch`, `toldCommitted`) in the helper, and say why in the PR.
3. Never widen an exception or drop an invariant to get green. A finding the code really has goes in the report with its trace.

## When the code changes on purpose

Change the matching event or reference in `tests/helpers/save-restore-model.ts`, run the deep profiles, and replay at least one past bug (below) to show the model still fails on it. Then move the sync commit forward.

## Replaying a past bug

```bash
git worktree add --detach /tmp/replay 9c620e19~1
ln -s "$PWD/node_modules" /tmp/replay/node_modules
mkdir -p /tmp/replay/tests/helpers
cp tests/helpers/save-restore-model.ts /tmp/replay/tests/helpers/
cp tests/save-restore-model.test.ts /tmp/replay/tests/
(cd /tmp/replay && bun test tests/save-restore-model.test.ts)   # red
git worktree remove --force /tmp/replay
```

Known reds: `52493831` (before #1597: a request's pay earned after a refinery commit's candidate is undone by its adoption), `ae3bc131` (before #1370: a purchase after a refinery commit's candidate is undone by its adoption), `9c620e19~1` (before PR #708: a never-docked death throws; a failed undock flush holds no `lastDocked` fault; a dock purchase is lost at launch), `e65eed2e` (PR #708 before its launch-snapshot fix: `lastDocked` written in flight), `d42b3a94` (PR #1024 before Sage round 1: a read-back adopts a commit twice), `2bd8b429` (PR #1024 before round 2: a late failed read reinstates an answered commit as uncertain).

## What it does not cover

- IndexedDB itself, Web Locks, other tabs, `CommanderCatalog` (rename, delete, import, pointers).
- Permadeath, the `eject` cause, `quit`, `jump` and `new-game` flushes, the debounce retry cap (one write failure per path), the death-wake notice.
- A death while docked (the arrival rails and the berth): `tests/save-store.test.ts` "dock, death without an undock" covers it by example.
- The world and the commander beyond credits, `txSeq` and `dockedAt`; loadout, hold and world contents stay with the example tests.
- The uncertain-commit check reads the private `uncertainCommit.candidateTxSeq` through a cast; when `hasUncertainCommit` is true and that field cannot be read, the check reports it instead of passing.
- States are merged on a fingerprint of the game, the disk, the pending operations and the store's fields; a difference hidden inside a closure the fingerprint cannot see could merge two states.
- A pass covers the bounds of the profile that ran, not every length of play.

## Coverage record

| Check | Covers |
| --- | --- |
| all six invariants | `src/save-store.ts`: `SaveStore.markDirty`, `flush`, `run`, `commit`, `commitUnsettled`, `adoptCommitted`, `checkpointBlob`, `liveCarries`, `obsoleteAnswer`, `readBackCommit`, `settled`, `revertToLastDocked`, `checkpointFor`, `CHECKPOINT_FLUSHES`, `FLUSHES_WHEN_CLEAN` |
| `never-docked-checkpoint`, `death-restores-launch` | `src/death-checkpoint.ts`: `firstCheckpoint`, `hasDocked`; `src/holdings.ts`: `holdingsAfterDeath`, `commanderAfterDeath` |
| `purchase-kept` | `src/station-commerce.ts`: `transactAtStation`'s `commit-pending` refusal |
| `settlement-kept` | `src/station-console.ts`: `requestCommitRefusal` |
| event guards | `src/station-commit.ts`: `StationCommits.pending` and `run`, which the refinery desk and the handover queue commit through; `src/main.ts`: `saveFlush`, `launch`, `consoleInput` and `actOnRequest` where they read `StationCommits.pending`, `game.onDeath` |

**Sync commit: 52493831** The model was last confirmed to describe the covered code at that commit, with #1597's guards and their move to `src/station-commit.ts` (#1598) on top. When `git log 52493831..HEAD -- src/save-store.ts src/station-commit.ts src/death-checkpoint.ts src/holdings.ts` lists commits, or `src/main.ts` changes the guards above, re-read them against the events table, run the deep profiles, and only then move this commit forward. `/maintain-formal-verification-skill` walks that.

## Missing-shipment custody (node #1430)

`bun test tests/missing-shipment-save.test.ts` adds incident scenarios to the same model events through `checkSaveRestoreTrace`. Its summary includes the independent item states, so a committed handover lost by death or retry changes the invariant comparison. The traces cover write failure and retry, lost acknowledgement and read-back, partial settlement, launch and death. These are explicit traces, not an exhaustive search of incident interactions. The existing breadth-first profiles remain unchanged for ordinary commander transactions.

The death path restores incident custody from the launch checkpoint while keeping live handed-over items and world observations. Absent incidents require no extra state. A malformed incident is refused by the real envelope parser before a commit writes it.
