# Node #1445 — rescue berth

Equipment sells an optional Rescue berth through the existing catalogue, stock, utility-slot and purchase controls. The Requests Journal offers explicit transfer from a held sealed pod into a free berth and back again, including in flight. Boarding frees exactly one cargo tonne while keeping carried mass, identity and destination. Returning to the pod requires capacity. Safe handover clears the occupied slot.

The berth slot is an optional field on the incident's pod record. Absent means the legacy sealed pod; no schema bump or irreversible migration is required. Load and checkpoint restoration reconcile missing fittings and duplicate occupancy without deleting the survivor. Malformed occupancy fields refuse their save. The pilot's escape pod remains a separate fitting. Occupied replacement, removal and hull exchange refuse through station commerce, and custody never becomes saleable cargo. The Equipment handling preview includes carried survivor mass.

Default: One size-one E-grade utility option named Rescue berth, because one seat is the bounded entry option requested by the node.
Default: Cargo-scoop price and mass weights, zero continuous power draw and trade rung zero, because this reuses its entry cost and power class without altering existing installed fits.
Default: Always stock the entry berth with the existing essentials, because deterministic access preserves other stock draws.
Default: Refuse hull exchange while occupied, because returning to the pod or disembarking gives the pilot a reversible route to exchange.
Default: Occupancy naming a missing fitting, or a duplicate occupied slot, returns to the sealed pod, because custody must survive a restored fitting change.
Default: Board the first free berth in loadout order, because existing slot order is deterministic and no new seat-selection interface is needed.

## Headless and build evidence

TDD began with `tests/rescue-berth.test.ts` failing on the absent mass projection export. The final rescue suite passes 13 tests / 98 assertions. It exercises production catalogue, stock, fit, commerce, hold, handover, parser, checkpoint and save-store interfaces. Controls include no fitting, a full hold, repeated transfer, two free berths, independent freight return, malformed saves, duplicate occupancy across two real incidents, missing checkpoints and an already-landed survivor. The durable case injects a failed write, commits boarding, reads the live record back, commits landing and reads the checkpoint back.

The required full test run was executed once: 9,838 passed and two stale structural expectations failed across 587 files in 903.64 s. Both expectations were corrected and their targeted reruns passed: 28 world-wiring tests and 12 long-range-tank tests. The writer list now includes reconciliation; the historical catalogue/stock hashes still assert every pre-existing row unchanged while excluding the added berth. Subsequent focused runs cover the final checkpoint and UI changes. Logs: `/tmp/berth-full-test.log`, `/tmp/berth-wiring-test.log`, `/tmp/berth-tank-test.log`, `/tmp/berth-final-rescue.log` and `/tmp/berth-mutation-fixes-tests.log`.

Final typecheck, build, formatting and ESLint checks passed. Logs: `/tmp/berth-tsc-final.log`, `/tmp/berth-build-final.log`, `/tmp/berth-format-final.log`, `/tmp/berth-lint-final.log`.

## Mutation evidence

Mutation selection explicitly includes the required rescue test filename for the modules it exercises. An initial attempt was stopped after showing that the handover's older colocated tests omitted rescue coverage. The completed batch at `3e205216` identified the remaining follow-ups. After the tests and simplifications, the five affected files were rerun sequentially using the runner's supported shards, all exiting zero: handover 62 caught; reconciliation 29 caught / 2 ignored; Equipment preview 17 caught; checkpoint state 20 caught; Equipment rendering 20 caught.

Combined evidence covers all 15 eligible changed files: **204 variants, 202 caught, 2 ignored, zero survivors or errors**. The aggregation verifies byte-for-byte source equality between the completed batch and final code for each reused unchanged-file result. Its per-file revisions and reports are in `/tmp/node-1445-combined-mutation-summary.json`. The retained batch is `/tmp/node-1445-mutation-before-followups`; final reruns are `/tmp/node-1445-mutation-shard-{2,4,6,9,12}-15`, with logs `/tmp/berth-mutation-shard-<index>-15.log`. Rendering-heavy `src/main.ts` is excluded by the mutation runner and covered by the browser contract.

One equivalent is annotated at reconciliation's absent-berth early return: replacing the guard with false clones a row without changing serialized state. Independent reviewer `/root/comment_slice_review` approved the exception. The ConditionalExpression directive suppresses both true and false variants at that line. The pre-suppression report `/tmp/node-1445-mutation-before-followups/src_rescue-berth_ts.json` records mutant 16 (`true`) as Killed and mutant 17 (`false`) as Survived. Missing-fitting and duplicate-occupancy assertions remain active.

The same independent reviewer approved deleting one stock narration comment. The row-keyed seeded draw remains in code and the historical stock hashes remain unchanged; the ESLint comment baseline falls from 5 to 4. No restoration or application edits were made by the reviewer.

## Browser fixture and review

`scripts/lib/probe-rescue-berth.mjs` extends the existing outfitting launcher and its selection wiring. It uses seed 47, system 2's trade station and `tests/helpers/shipment-incident.ts` to prepare a real scheduled incident with its sealed pod held. A pinned fixture is serialized and then loaded through normal saved boot, because system-pinned boots intentionally disable saving. Equipment and Journal controls perform the purchase, transfer, repeat-control check, reload, occupied-removal refusal, explicit landing and empty-fitting removal. Placement suppresses automatic handover only during the final dock fixture so the occupied Equipment state and explicit landing control can both be observed. This is a station contract fixture; the shipped missing-freighter voyage remains separate.

The outfitting hardware run passed **55/55 checks, 1/1 selected gating probes**, in 124.7 s on ANGLE Metal / Apple M5 Pro. It exposed and verified a pending-save cache correction: console availability now includes pending-save state so removal controls redraw when the commit ends. Selection was inspected again on the final code head. Final-head rerun results follow below.

The supervisor owns Sage review and the reviewed-head smoke gate after creating the PR; this worker is forbidden to open or comment on a PR. Visual approval and approval of the changelog sentence remain with the principal.

Final code-head confirmation (`fe6903e6`): outfitting passed **55/55 checks, 1/1 selected gating probes**, in 127.2 s, peak load 5.0, on ANGLE Metal / Apple M5 Pro. All node-specific controls passed again: fit, transfer, one-tonne gain, repeat refusal, reload, occupied-removal disclosure, disembarkation and empty-berth removal. Logs are `/tmp/berth-probe-final.log` and `/tmp/berth-outfitting-final-output.log`; captures are `/tmp/node-1445-outfitting-final`. The other 138 probes were not run. This receipt-only commit leaves the verified code unchanged.
