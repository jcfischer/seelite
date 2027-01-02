# Bounded save flushes during refinery catch-up, node #1812

## Callers

Every write reads `Game.saveEnvelope()`: the debounced write, the dock, undock,
jump, quit and new-game flushes, `SaveStore.commit`, and the death restore. It
settled the world with `FreighterIncident.worldAt`, which replays synchronously.

With a refinery two or more periods behind, it now returns the world as last
settled and the pilot's clock in `commander.clockS`
([the spec](../specs/persistent-world-state.md)). The load drains through the
sliced scheduler, and commits answer `stale` until it has finished.

## Headless

`tests/refinery-flush.test.ts`, 30 days, one and four refineries, each world
also holding a player refinery job. Production runs are counted on the real
world iterator, and the death restore is counted until it resolves.

| Case | Runs in one flush |
| --- | --- |
| Failing control, settling at the flush | 1,440 and 5,760 |
| Before, during and just after a slice | 0 |
| One period away | 1 and 4 |

It also covers the reload and drain against an uninterrupted advance, loss
records, a repeated and a failed flush, an uncertain purchase, a death during a
backlog, a version 25 save, the deferred system relay, the version a deferred
record is written under and a boot from one. The first tests were written after
the change.

A record with `clockS` is save schema version 27, and every other record is
still 26.

`SAVE_MODEL_DEEP=1 bun test tests/save-restore-model.test.ts` passed 4 of 4 with
the source of `ba7eb91cfef8619827395e76d176729cc77f609b`. The model has no saved
clock, so it does not reach the new refusal.

## Hardware

Revision `ba7eb91cfef8619827395e76d176729cc77f609b`, Apple M5 Pro, ANGLE Metal.

```sh
SEELITE_PROBE_RENDERER=hardware node scripts/measure-industry-frames.mjs --flush
```

Each row is the peak of three page boots. A long absence and a short one use
`saveEnvelope()`. The old arm settles at the flush, as the code did before. Each
write goes through a real `SaveStore` into IndexedDB. Frames are measured
against 16.7 ms.

| Scene | Refineries | Arm | Flush ms | Next frame ms | Runs in a flush | Ready ms | Save bytes |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: |
| Flight | 1 | long | 1.1 | 17.9 | 0 | 383 | 4,447 |
| Flight | 1 | short | 1.7 | 17.1 | 1 | 14 | 4,506 |
| Flight | 1 | old | 27.9 | 50.7 | 1,440 | 382 | 4,400 |
| Flight | 4 | long | 1.2 | 17.6 | 0 | 1,515 | 4,698 |
| Flight | 4 | short | 2.1 | 16.8 | 4 | 14 | 5,399 |
| Flight | 4 | old | 143.6 | 166.7 | 5,760 | 1,815 | 5,490 |
| Docked | 1 | long | 1.7 | 18.0 | 0 | 464 | 4,482 |
| Docked | 1 | short | 2.5 | 18.0 | 1 | 33 | 4,542 |
| Docked | 1 | old | 32.6 | 50.0 | 1,440 | 484 | 4,435 |
| Docked | 4 | long | 1.9 | 18.6 | 0 | 1,632 | 4,735 |
| Docked | 4 | short | 2.9 | 18.5 | 4 | 35 | 5,435 |
| Docked | 4 | old | 143.0 | 168.0 | 5,760 | 1,888 | 5,529 |

A 60 Hz frame is about 16.7 ms, so timer jitter puts some ordinary frames above
the reference. No long or short row had a next frame above 25 ms. Every old row
did. The fixture has no played progress, so its save sizes are small. Raw rows are
in `/tmp/seelite-industry-frames-46706.jsonl.flush`, outside the repository. The
matched control-and-replay matrix of node #1809 was not rerun.

## Browser probes

At `ba7eb91cfef8619827395e76d176729cc77f609b`:

- `npm run probe:select -- --base origin/main --head HEAD` selects every probe,
  because `src/main.ts` changes boot wiring.
- `npm run probe:smoke -- --base origin/main --head HEAD`: 3 of 3 passed. This
  is not a full-suite pass.
- `npm run probe:one save`: `probe-save.mjs` and `probe-save-storage.mjs` passed.

## Unit tier

At `ba7eb91cfef8619827395e76d176729cc77f609b`, `npm test` on this host: 13,343
pass and 4 fail. The four are the tests of `tests/shipyard-lightmaps.test.ts`,
which time out at 60 s in the full run and pass alone. The full run was not
repeated at the merge base.

`MUTATION_CONCURRENCY=4 npm run test:mutation:changed`: 45 mutants, no
survivors. It skips `src/save-store.ts`.

## Limits

- A build from before version 27 refuses a deferred record and leaves it as it
  was, so a rollback cannot load that Commander until the newer build has
  drained it.
- The drain after a load starts with no Traffic actors, so a loss scheduled in
  the pilot's own system can be judged differently from an uninterrupted drain.
- A death during a backlog dates its wreck at the last settlement.
- No browser run boots the game from a record that holds `clockS`. The
  measurement parses the record and advances it in the page.
- The other synchronous callers of `worldAt`, such as the jump, are unchanged.
