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
world iterator.

| Case | Runs in one flush |
| --- | --- |
| Failing control, settling at the flush | 1,440 and 5,760 |
| Before, during and just after a slice | 0 |
| One period away | 1 and 4 |

It also covers the reload and drain against an uninterrupted advance, loss
history, a repeated and a failed flush, an uncertain purchase, a death during a
backlog, a version 25 save and the deferred system relay. The test was written
after the change.

`SAVE_MODEL_DEEP=1 bun test tests/save-restore-model.test.ts` passed 4 of 4 at
`e2016e450af937779529a21926dd133d7ab0876f`'s source. The model has no saved
clock, so it does not reach the new refusal.

## Hardware

Revision `cd09a28dd4b5c853cf5a560a704697f10f38c211`, Apple M5 Pro, ANGLE Metal.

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
| Flight | 1 | short | 1.7 | 16.7 | 1 | 14 | 4,506 |
| Flight | 1 | old | 27.4 | 51.2 | 1,440 | 382 | 4,399 |
| Flight | 4 | long | 1.2 | 17.0 | 0 | 1,515 | 4,700 |
| Flight | 4 | short | 2.1 | 16.7 | 4 | 14 | 5,397 |
| Flight | 4 | old | 134.5 | 150.9 | 5,760 | 1,819 | 5,494 |
| Docked | 1 | long | 1.6 | 18.0 | 0 | 471 | 4,482 |
| Docked | 1 | short | 2.4 | 18.4 | 1 | 39 | 4,541 |
| Docked | 1 | old | 31.1 | 50.0 | 1,440 | 490 | 4,437 |
| Docked | 4 | long | 1.6 | 17.0 | 0 | 1,626 | 4,735 |
| Docked | 4 | short | 2.9 | 17.7 | 4 | 32 | 5,437 |
| Docked | 4 | old | 140.6 | 151.7 | 5,760 | 1,881 | 5,527 |

A 60 Hz frame is about 16.7 ms, so timer jitter puts some ordinary frames above
the reference. No long or short row had a next frame above 25 ms. Every old row
did. The fixture has no play history, so its save sizes are small. Raw rows are
in `/tmp/n1812-final.jsonl.flush`, outside the repository. The matched
control-and-replay matrix of node #1809 was not rerun. After this revision the
script's URL calls were written out in place, for the rule in
`tests/game-url.test.ts`.

## Browser probes

At `cd09a28dd4b5c853cf5a560a704697f10f38c211`:

- `npm run probe:select -- --base origin/main --head HEAD` selects every probe,
  because `src/main.ts` changes boot wiring.
- `npm run probe:smoke -- --base origin/main --head HEAD`: 3 of 3 passed. This
  is not a full-suite pass.

At `e2016e450af937779529a21926dd133d7ab0876f`, with the same `src/`:

- `npm run probe:one save`: `probe-save.mjs` and `probe-save-storage.mjs` passed.

## Unit tier

`npm test` on this host: 13,337 pass and 4 fail. The four are the tests of
`tests/shipyard-lightmaps.test.ts`, which time out at 60 s in the full run.
They pass alone, and they fail the same way with
`tests/refinery-flush.test.ts` left out. The full run was not repeated at the
merge base. The boundary tests added after it pass with the save tests.

`npm run test:mutation:changed` at `85e69bbe`: 40 mutants, no survivors. It
skips `src/save-store.ts`.

## Limits

- A build from before `clockS` loads such a record on the world clock.
- The drain after a load starts with no Traffic actors, so a loss scheduled in
  the pilot's own system can be judged differently from an uninterrupted drain.
- A death during a backlog dates its wreck at the last settlement.
- No browser run boots the game from a record that holds `clockS`. The
  measurement parses the record and advances it in the page.
- The other synchronous callers of `worldAt`, such as the jump, are unchanged.
