# Incident memory checkpoint — node #1439

The optional memory on a missing-shipment incident records observations with source, observation time, knower and subject. Its incident identity includes galaxy, carrier, replacement generation and voyage. Contacts reference those observations; onward passage and exclusivity promises and buyer receipts occupy separate collections from the pilot's local copies. Removing a copy preserves independent witness knowledge.

The existing world serializer and commander envelope carry this field without a schema change. Legacy absence remains absent. The existing death reconciliation retains world knowledge and obligations while restoring physical item custody. Durable transfer tests use SaveStore's existing checkpoint commit, retry and txSeq refusal. The transfer function records the receipt; it does not set prices or change the wallet. Future paid deal handlers belong in Holdings: the wallet change and receipt write must be one act, adopted through the same commit interface.

Default: Reuse the existing sparse singleton incident per galaxy, because it already retains the active case or latest closed case without an event log.
Default: Bound each memory collection to 16 entries and names to 128 characters, because the existing incident observation bound is 16 and rejecting overflow preserves referenced facts and unresolved obligations.
Default: Keep observations, contacts, receipts and promises until their incident is replaced, because deleting referenced facts would lose independent knowledge or unresolved obligations.
Default: Passage destinations are descriptive strings, because this checkpoint stores an existing obligation without adding travel simulation or a destination matching rule.
Default: Show remembered observations and passage status in existing Requests handoff reports, because this reuses the cockpit's established presentation.

Validation refuses unknown fields, missing references, invalid or future times, duplicate facts or receipts, conflicting pending promises, an exclusive sale with another receipt or retained local copy, and changes that erase facts, contacts or receipts or reopen a settled promise. Existing item-custody validation remains in force. No migration or global truth projection is added. Guided and free starts are unchanged. This is persistence infrastructure rather than a major new playable mechanic under the changelog definition.

Verification uses the reproducible seed 47, system 2 voyage in `tests/helpers/shipment-incident.ts`, plus a legacy commander without memory. `tests/incident-memory.test.ts` exercises the real envelope, visible handoff report, galaxy switch, death, failed write and retry, duplicate transfer refusal, shared and exclusive transfers, malformed saves, bounds and uncertain-write checkpoint-model trace. The save-restore model summary now compares memory as well as physical items.

The existing `save` browser contract is extended through its normal launcher. It binds a generated voyage on the probe's own seed, writes partial recovery, witness knowledge and a pending onward-passage promise into IndexedDB, reloads the game, and compares the complete incident and Requests report projection. The pre-feature commander is the contrasting control. This is functional evidence; visual judgement remains with the principal.

Observed results on this host:

- Full headless run: `npm test` passed 9,423 tests, zero failures, 159 snapshots (1,025.77 s), before the additional mutation-driven assertions. Log: `/tmp/node1439-full-tests.log`. Subsequent focused runs passed, including the final 21 incident-memory tests; the final mutation run also executes the strengthened incident-parser tests.
- `MUTATION_CONCURRENCY=4 npm run test:mutation:changed`: three production files, 435 mutants caught, zero survivors or timeouts (473.29 s). Report: `reports/mutation/changed/index.html`; log: `/tmp/node1439-mutation3.log`. Earlier mutation findings led to independent boundary and retention assertions rather than suppressions.
- Typecheck, production build, focused ESLint, launcher wiring and whitespace checks passed. Build log: `/tmp/node1439-build.log`.
- Probe selection at implementation head selected 90 affected contracts. The worker ran the explicitly required save contract only, as directed by the task/build SOP; this is not a smoke or full-suite claim. Selection log: `/tmp/node1439-selection.log`.
- `npm run probe:one -- save`: 41/41 checks passed on ANGLE Metal, Apple M5 Pro, in 423.7 s. Log: `/tmp/node1439-save-probe.log`. The sandboxed attempt stopped before checks on a denied process-table read; the successful run used host browser-runner access.
- Browser fixture: probe seed 42, galaxy 0, system 0 (CELAATGE), carrier `0:station-trade/traffic-00`, instance 0, voyage 0, outbound to refinery TERILALA. Observation at 616.1577612881766 s; save at 728.3040804948678 s. Reload retained the held tonne of Machinery, Mara's independent observation of incoming fire with attacker unidentified, the local copy, and the pending home-station passage promise. The Journal's five visible outcome lines exactly matched the pre-save report projection. The legacy commander control also passed.

Sage/PR handling and the principal's visual judgement remain with the supervisor and principal under this worker's no-PR operating contract.

## Sage review round 1

All seven findings were taken. Promise IDs are compared only after every promise is validated, and cross-receipt checks follow validation of every receipt. Regression cases insert null at the start and after a valid element, through both the parser and the save envelope. The pre-fix run failed with null-property TypeErrors for both collections; the same tests now receive the normal inconsistent-record refusal. Journal observation times round to whole seconds while the stored timestamp retains its precision.

The exclusivity predicate and monotone retention checks now have shared helpers. Test imports are hoisted and repeated sale fixtures use a helper. CONTEXT.md scopes the shipment use of Incident and assigns future paid information sales to Holdings, including the wallet and receipt write in the same act. This uses the review's documentation alternatives without adding monetary policy.

Default: Display observation times as rounded whole seconds, because fractional simulation clock precision is useful in saves but adds noise to the Journal.

Review-pass checks: 23 incident-memory tests passed after the regression run demonstrated three failures before the fixes (log: /tmp/node-1439-review-red.log). Typecheck, focused ESLint, launcher wiring, production build and whitespace checks passed. The required full host suite passed 9,432 tests with zero failures and 159 snapshots in 1,016.32 s (log: /tmp/node1439-review-full-tests.log). Mutation testing requires a clean committed checkout; its initial invocation refused before executing tests, so it follows the review-fix commit.

Final review-pass mutation result: 406 mutants across three production files caught, zero survivors and zero timeouts, in 360.94 s. The incident-memory module accounts for 391 mutants. Report: reports/mutation/changed/index.html; log: /tmp/node1439-review-mutation.log.

Review-pass browser limitation: selection was inspected before invoking the unchanged save contract (log: /tmp/node1439-review-selection.log). The normal save launcher waited 2,443 seconds for another ranger worktree's capture, then stopped before checks because the sandbox denied the runner's process-table read (log: /tmp/node1439-review-save-probe.log). The host-access retry queued behind that work's next capture; only this task's queued runner was stopped. A bounded host invocation with PROBE_LOCK_WAIT_MS=0 exited 75, NOT RUN, because the shared lane remained held by the after capture (log: /tmp/node1439-review-save-probe-bounded.log). No browser pass is claimed for this review head. The earlier implementation fixture and 41/41 result above are historical evidence; the supervisor still owes the save contract on the reviewed head. Other worktrees and their capture processes were left untouched.
