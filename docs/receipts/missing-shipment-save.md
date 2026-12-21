# Node #1430 — missing-shipment save overlay

Authority: [Missing freighter stage 1, D34](https://github.com/jcfischer/seelite/issues/563), [persistence resolution](https://github.com/jcfischer/seelite/issues/1425), and the principal's instruction to deliver this slice autonomously. The checkpoint is `cp-mf-overlay`.

The optional `missingShipment` galaxy domain retains one bound voyage, independent observations and identification, scheduled/lost phase, market application time, a named sealed pod, one claimed tonne and a partial recorder. Each item has one custody state; its source is the containing galaxy and voyage binding. A `resolvedAtS` marker retains the row after all three handovers, preventing a fresh incident from occupying that galaxy. No activation or cockpit projection is added. Coordinates are regenerated, never saved.

Validation uses the production voyage collector and manifest, with exact identity and time comparison. Replaying at completion alone changes a return voyage's arrival instant by approximately 0.1 ns; collecting the original flown visit preserves exact validation instead of introducing a tolerance. A bounded cache retains sixteen validated bindings; mutable recovery facts are checked on every parse.

Defaults:

- An absent overlay means no incident, following the existing additive reader convention; schema and generator versions are unchanged.
- Keep sixteen observation records, each with a bounded source name and time, because stage 1 needs bounded provenance rather than an event log.
- Retain the resolved row with a single completion timestamp, because its independent outcomes and source remain available without another ownership table.
- Restore launch custody on death while preserving live committed handovers, because the existing checkpoint governs commander loss and the world retains settled outcomes.

`tests/missing-shipment-save.test.ts` exercises the real serializer/parser, pre-feature fixture, scheduled loss, cross-galaxy custody, partial and complete settlement, malformed data, detached serialization, return voyages, failed commit/retry, stale transactions and death restore. The existing save-restore model accepts an optional incident scenario and replays failed-write and lost-acknowledgement traces through its real SaveStore events.

Verification logs are outside the repository under `/tmp/node1430-*`. The save browser probe now seeds a genuine generated voyage, writes through the real envelope and IndexedDB, reloads the game and reads partial recovery back. Its old-commander arm requires a playable boot with an absent overlay. The local run is subject to the shared probe lock; the delivery report distinguishes a completed probe from NOT RUN. Sage and the final browser suite belong to the supervisor's PR/review stage under this worker's operating contract.

This is persistence infrastructure, not a major player-visible change under `src/changelog.ts`, so no public changelog entry is added.

Local browser result: `PROBE_LOCK_WAIT_MS=1000 npm run probe:one -- save` exited 75 (`NOT RUN`). PID 3401 was confirmed to be a live `node scripts/probe-all.mjs` process holding `/tmp/seelite-probe.lock` for another worktree. The initial attempt waited over four minutes before being stopped; the lock was not removed or bypassed. The supervisor still owes execution of the extended save probe.

Final host verification: `npm test` passed 9,119 tests across 546 files (153 snapshots, zero failures). The new file passed all 22 tests. Typecheck, build, formatting, affected-file ESLint and launcher wiring passed. Probe selection fell back to all contracts because TypeSafe was unavailable for an ambiguous production change; this worker did not run the full browser suite, in accordance with its operating contract.

## Sage round 1

Holdings now owns incident custody on death. SaveStore passes the world from the checkpoint envelope that `checkpointFor` already parsed, removing the separate parse and post-processing rule. A direct Holdings regression failed before the move and now covers destruction, ejection, launch custody, committed handovers and an absent checkpoint world. A real `SaveStore.commit` test verifies that an invalid bound station causes rejection before any backend write or adoption.

The parser-layer split, cached-validator extraction and shared binding-field list suggestions are deferred. Moving canonical validation out of `parseWorld` would change that public reader's validation contract; this correction keeps it intact. The extraction and field-list changes are independent readability refactors and are left out of the custody fix.

Round 1 browser selection selected 136 contracts through dependencies. In accordance with the worker's scope, only `npm run probe:one -- save` was attempted. With `PROBE_LOCK_WAIT_MS=1000` it returned exit 75, `NOT RUN`: the lock reported PID 3401 in worktree `seelite-1490`. No browser pass is claimed. Logs: `/tmp/node1430-round1-selection.log` and `/tmp/node1430-round1-probe.log`.

Round 1 host verification: the six focused files passed 183 tests; all three deep save-restore profiles passed; the seven import-cycle tests passed. Build, typecheck, formatting and affected-file ESLint passed. The single required full `npm test` run finished with 9,120 passes and one failure: the source wiring check did not yet recognize the custody writer newly called by Holdings. Its writer list was updated for Holdings only, preserving the Game's list. Both affected files then passed all 52 tests, and typecheck, formatting and ESLint passed again. The full command was not repeated, following the worker's once-only rule; the supervisor reruns it on the committed head. Logs: `/tmp/node1430-round1-full.log`, `/tmp/node1430-round1-final-focused.log`, `/tmp/node1430-round1-deep.log`.

## Sage round 2

The clock and parser now share the scheduled/lost boundary through `missingShipmentPhaseAt` and `advanceMissingShipment`. The regression exercises the real envelope immediately before, exactly at and immediately after loss, and checks that advancement preserves the independent recovery facts. It first failed because the shared helpers did not exist. The unused scenario parameter was removed from `checkSaveRestoreModel`; incident scenarios remain on the explicit trace API.

The voyage-law version suggestion is declined for this slice. There is no changed simulation law to migrate here. A version field alone cannot preserve the old replay implementation, and accepting mismatched versions on structural checks would weaken the required bound-voyage validation. New envelope regressions show that a scheduled or resolved incident with ordered, finite but unflown completion times must still refuse. A future simulation change must retain the prior validator or provide a migration; compatibility across such a change is not claimed by this receipt.

Round 2 selection reached 136 contracts through dependencies. The required save-only probe returned exit 75 (`NOT RUN`) after the shared lock wait; PID 3401 in worktree `seelite-1490` still held it. No browser pass is claimed. Log: `/tmp/node1430-round2-probe.log`.

Round 2 host verification: the single full `npm test` run passed all 9,124 tests across 546 files, with 153 snapshots and zero failures (858.44 seconds). Build (including typecheck and distribution size check), affected-file ESLint, formatting and `git diff --check` passed. Logs: `/tmp/node1430-round2-full.log` and `/tmp/node1430-round2-build.log`.

## CI mutation pass

The changed-line mutation jobs failed on 118 survivors. The parser now relies on the exact leg and loss-point comparison for the time ordering, voyage, system seed, system name and replayed pose, so the separate checks of those are gone. A leg with no lawful cargo is refused explicitly. `tests/missing-shipment-state.test.ts` and `tests/world-state-missing-shipment.test.ts` cover the parser and the world wiring; the first also shortens each mutant's test run.

Local `npm run test:mutation:changed`: 3 files, 327 mutants, 0 survivors. `npm run probe:one -- save` passed on the hardware renderer (342.9 s), which supersedes the `NOT RUN` results above. It covers that probe only.

## Sage round 4

A save that omitted `lossAtS` passed validation on a leg with no loss point, because two absent values compared equal. The parser now refuses an absent loss point. The regression binds the voyage at its own completion time, where no loss point exists, and failed before the fix.

The shared test fixture and the looser refusal matcher suggestions are declined. Both are test refactors with no effect on what is verified, and the exact refusal message keeps the rejection tests from passing on an unrelated error.

Round 4 host verification: the full `npm test` run passed 9,140 tests with zero failures. `npm run test:mutation:changed` reported 329 mutants and 0 survivors. `npm run probe:one -- save` passed on the hardware renderer (359.9 s), covering that probe only. Typecheck, formatting and both lint gates passed.
