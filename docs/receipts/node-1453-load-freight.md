# Node #1453: freight committed at departure

Traffic's actual launch transition commits lawful commercial freight in game-time, then canonical carrier order. Each accepted load records its origin, actual quantities and frozen manifest. Scanner observations, missing-shipment bindings, legal destruction drops and both ends of inter-system travel read that cargo. Industry stock movements remain separate from the commander's stock deficit, wallet and ladders.

The internal industry policy is absent by default. The tests and browser fixture enable the same production path. Optional fields preserve legacy saves without a migration. No destination credit is applied by this slice.

## Reversible defaults and dependency boundary

- Default: Keep dispatch behind the off-by-default internal industry policy until the balance review on node #1428, because the economics remain unratified.
- Default: Keep pending outbound cargo authoritative through the return and refuse a second load until the arrival-accounting slice unloads it, because destination credit and terminal accounting belong to the following slice. A projected return alone does not release this custody.
- Default: Freeze the voyage's existing private contraband with its commercial cargo, because this node introduces no new contraband policy. Only lawful actual quantities debit the station.
- Default: Persist an authoritative manifest even when no lawful cargo loads; it may be empty or retain private contraband, because a scan must not fall back to a generated hold after refusal.
- Default: Reserve destination demand against active incoming lawful cargo without crediting its shelves, because competing departures must share the same need.
- Default: Keep arrival timestamps as route estimates until the arrival slice observes the terminal boundary, because this node performs no arrival accounting.
- Default: Persist a bounded actual-departure witness on a bound incident, because the frozen incident cargo must remain valid after transient freight rows compact.
- Default: Require loading strictly before the bound loss, because the game clock resolves the loss before freight at an equal instant.

No new law policy, scanner or visual asset is introduced. The existing human gate remains in force for visual judgement; this receipt makes no subjective visual claim.

## Headless verification

TDD began with the absent dispatch module. Regressions observed failing before correction included duplicate reservation of destination demand, destruction's redundant clock settlement, delayed incident loading and an equal-time incident loss. The tests drive generated voyages, Traffic lane refusal and actual launch, visible market and scanner results, underlying stock and cargo state, both inter-system directions, legal drops and loss replay. SaveStore flush/reload exercises durable effects.

On implementation head `756270cd`:

- `tests/load-freight.test.ts`: 29 passed, 210 assertions (`/tmp/node1453-load-final.log`).
- Eight affected test files: 266 passed (`/tmp/node1453-mutation-focused-final.log`).
- Production build, typecheck and distribution size check passed (`/tmp/node1453-build-final.log`).
- Comments, script lint, format and launcher wiring passed (`/tmp/node1453-lint-final.log`).

Changed-line mutation gate on `fbeba56d`: passed across 12 files, 491 mutations, zero survivors, 977.33 s (`/tmp/node1453-mutation-complete.log`). The report has 487 killed, two timeouts and two reasoned exclusions (one existing, one added here). The automatic mutation selector skips `src/main.ts` because of its browser dependencies; production wiring is exercised by the focused browser contract and the Game destruction harness.

The final production build, including typecheck and the 25 MiB per-file distribution limit, also passed at `fbeba56d` (`/tmp/node1453-build-verified.log`). The standard existing chunk-size warning remains. The ancestor check against `origin/main` and whitespace checks passed.

The one full unit-suite run found 12,126 passed and 14 failed on the first implementation (`/tmp/node1453-full-test.log`). The failures were thirteen cases in `tests/missile-assault.test.ts` and one in `tests/carrier-hit-pin.test.ts`: the liveGame method extractor followed destruction's new worldAtClock call into browser dependencies. The added call was redundant with the preceding carrier transition. Destruction now consumes the world already adopted by its preceding carrier transition. All fourteen cases pass in the subsequent affected runs. The full suite was not repeated, following the worker's once-only instruction; this receipt does not claim a full-suite green.

The first changed-line mutation run exposed missing identity, Operational condition and clock contrasts. The second run at `756270cd` covered 499 mutations and left four survivors (`/tmp/node1453-mutation-final.log`). Follow-up `224998fc` added a same-count, same-quantity distinct-good refusal and a fresh non-departing Traffic notification contrast. Independent review confirmed the other two conditions were redundant on validated state and real projections: every live load retains custody, and a hauler's system determines direction. Those conditions were simplified.

The five affected suites then passed 201 tests and 3,609 assertions; typecheck, comments and format passed (`/tmp/node1453-final-contrasts.log`, `/tmp/node1453-final-comments.log`, `/tmp/node1453-final-format.log`). An intermediate rerun was stopped after its saved-state report exposed one remaining diagnostic contrast (`/tmp/node1453-mutation-verified.log`). Follow-up `fbeba56d` preserves the existing empty-load diagnostic and adds a mixed zero-plus-positive load assertion for the per-line validation error. The freight and save suites then passed 128 tests and 1,038 assertions; typecheck, comments and format passed (`/tmp/node1453-final-parser.log`, `/tmp/node1453-final-parser-comments.log`, `/tmp/node1453-final-parser-format.log`). No economic behavior changed after the browser run.

One independently reviewed equivalent ArrayDeclaration mutation is excluded: an inserted string has no voyage identity and cannot bind an actual departure.

The independent comment review approved removing obsolete always-derived/never-saved prose; four comment suppressions were removed. The final application review approved the saved manifest, cursor and incident witness boundaries and the single equivalent exclusion. The off-by-default change has no player-visible changelog entry. PR, Sage, broad browser gates and merge remain the supervisor's lane.

## Browser contract

Selection at `756270cd` selected 144 contracts because shared roots changed (`/tmp/node1453-selection-verified.log`). Per the worker's explicit scope, only `npm run probe:one -- station-route-traffic` was run. The ordinary launcher and selector include the extended contract. This is a manually filtered focused run; it does not complete the repository-selected PR browser gate or establish a full browser-suite pass.

The hardware run used Chromium with the Apple M5 Pro Metal renderer. Fixture: seed 47, system 2, carrier `2:station-trade/traffic-00`, voyage 0, source `2:station-trade`. At actual launch `142.2672187210992 s`, Metallic ore POOR fell from 56 t to 0 t and the committed hold gained exactly 56 t. The manifest and the real Identity Scanner both showed 4 t Slaves plus 56 t Metallic ore POOR. Scanning left freight state unchanged. An unpinned en-route reload restored system 2, that same saved cargo and the dated scan with the industry policy absent; phase was `local-departure`, fault was null.

All four new freight checks passed. The complete contract was 48/49 on `756270cd` (`/tmp/node1453-station-route-final-probe.log`). The sole red was the existing row “a distant carrier retained in trafficContacts cancels without a loss”: `{distant:true,cancelled:false,operational:false,noEpisode:false}`. The unmodified contract on exact `origin/main` base `4f78a99f` reproduced the same sole failure, 44/45 (`/tmp/node1453-base-probe.log`). That temporary detached base worktree was removed; the implementation worktree remains for supervisor verification and push. The retained-contact fixture expects a render-filled contact to suppress a loss; the existing simulation-state loss guard no longer grants that premise. No unrelated repair or quarantine was added in this node.

The first sandboxed probe attempt stopped at its denied process-table check before Chromium. Subsequent runs used the host lane. Shared GPU acquisitions were separated by at least ten minutes. Mutation reports and raw logs remain outside versioned source; the figures above are the receipt.

## Sage review round 1

All ten findings were addressed. A refused later load now removes its matching scheduled forecast when that voyage has no committed cargo. Existing cargo, duplicate departures and industry-off behavior are preserved. The Game adopts this reconciliation even when no new load commits, and returns before world settlement when there are no eligible voyages.

Traffic now reprojects a retained actual departure at its start when the launch traversal finished between projections. The regression drives the real authority at 20-second intervals: outbound industry-off, then an enabled return whose entire launch falls between the docked and en-route projections. The return commits once and its manifest survives reload. This does not manufacture departures for inactive visits or replay launches from before the authority's preceding projection.

Committed-load lookup, legacy manifest fallback and loss settlement have single shared implementations. The screen and till both pass explicit stock movements to `shelfQuantity`. The Manifest, Scan record and Freight load glossary entries now describe saved committed lines; the receipt uses Operational condition.

Default: Remove a refused voyage's uncommitted scheduled forecast and keep earlier cargo in custody, because a forecast must not become a loss of stock that never loaded.
Default: Reproject the retained launch at its actual start, because the authority already owns that timestamp and the loading-station identity must come from the same route projection.

The refusal regression failed before correction with a scheduled Machinery forecast remaining instead of an empty incident list (`/tmp/node1453-review-refusal-red.log`). The skipped-launch regression failed before correction with one launch notification instead of two (`/tmp/node1453-review-launch-red.log`). The corrected affected run passed 359 tests across ten files, including the new refusal, return-launch and explicit shelf-movement contrasts (`/tmp/node1453-review-affected.log`). Build, typecheck, formatting, script lint, comments, launcher wiring, whitespace and the `origin/main` ancestor check passed.

The focused hardware browser rerun was 48/49 in 98.1 seconds (`/tmp/node1453-review-probe.log`, `/tmp/node1453-review-probe-launch.log`). All four freight checks passed. Its industry-off control now observes a real launch at `142.2672187210992 s` with stock unchanged and freight absent. Enabling industry on the same seed 47/system 2/carrier fixture again moved 56 t Metallic ore POOR from origin to carrier, matched the real scan (4 t Slaves plus 56 t Metallic ore POOR), and restored both hold and dated scan after an en-route reload with policy absent and no save fault. The sole failure remains the retained `trafficContacts` row with the same `{distant:true,cancelled:false,operational:false,noEpisode:false}` result recorded on base `4f78a99f` in `/tmp/node1453-base-probe.log`; it was not changed. Selection still expands to 144 contracts (`/tmp/node1453-review-selection.log`); this worker ran only its authorized focused contract, and the supervisor owns the broader gate.

The required full host `npm test` run passed: 12,162 tests, zero failures, 221 snapshots and 20,296,998 assertions in 1,147.19 seconds (`/tmp/node1453-review-full-test.log`). No full unit rerun was performed. The return regression additionally checks the same production seam for a literal 8 t Food load, its matching origin debit and unchanged cargo on repetition; its focused rerun passed (`/tmp/node1453-review-return-mass.log`). Production code was unchanged during this additional contrast.

The chained mutation command refused the dirty checkout before mutation execution: `mutation-changed needs a clean checkout at MUTATION_HEAD_REF; commit changes first or use a disposable snapshot` (`/tmp/node1453-review-mutation.log`). The reviewed corrections are committed before running that gate; its result follows in the final verification receipt.

The first clean mutation run on `b21315b9` checked thirteen files and 464 mutations, leaving eight survivors in 914.62 seconds (`/tmp/node1453-review-mutation-clean.log`, `/tmp/node1453-review-mutation-first-summary.json`). One exposed a missing simultaneous unrelated-incident contrast. Three exposed unasserted cargo-loss provenance in the attacked-freighter path. The remaining four covered redundant optional/phase/cache conditions. No new mutation exclusions were added: dispatch now reads its seeded freight state, and Traffic always normalizes an actual launch at its retained start.

The refusal fixture now keeps a second real scheduled incident in system 8 while dropping only the refused system 2 forecast. The attack fixture uses seed 47/system 8 with industry enabled: its generated pirate attack has a committed Machinery line and both Metallic ore grades aboard. The real `loseAttacked` path saves `shipment-loss`, the carrier key and `playerRole: none`; reload preserves it and a replay returns no cargo. The follow-up affected run passed 250 tests and 3,803 assertions across six files (`/tmp/node1453-review-mutation-contrasts-final.log`). Build/typecheck, comments, formatting and whitespace checks also passed. These additional contrasts and simplifications use affected tests; the full unit suite was not repeated under the worker's once-only instruction.

Default: Normalize every observed actual launch at its retained start, because the freight hook then receives one consistent departure projection across clock-step sizes.

The final focused browser rerun after that normalization again passed all four freight rows, with identical seed 47/system 2 mass, scan and reload results. The complete contract remained 48/49 in 93.3 seconds, solely on the same retained-contact baseline failure (`/tmp/node1453-review-probe-final.log`, `/tmp/node1453-review-probe-final-launch.log`). No subjective visual approval is claimed.

The final clean changed-line mutation gate passed on `e71dcb6a`: thirteen files, 458 mutations, zero survivors and no errors in 900.88 seconds. The report contains 454 killed mutations, two timeouts and the two existing exclusions; no new exclusions were introduced in this review round. All 54 world-state mutations were killed, including the attacked-freighter loss-provenance variants (`/tmp/node1453-review-mutation-final.log`, `/tmp/node1453-review-mutation-final-summary.json`). The automatic selector still skips browser-dependent `src/main.ts`; the focused hardware contract exercised the final production launch wiring.

The final arithmetic changes have passing affected tests, build/typecheck and mutation checks, and the required full host unit run was performed once and passed. The focused browser contract has all four freight rows green and only the documented base failure. The implementation worktree remains for supervisor verification and push; this worker made no graph or remote changes.

## Retained contact probe repair

The earlier 48/49 result came from expecting a distant display contact to
cancel a loss. The loss guard has ignored presentation history since
0978803b (#1618). The probe now checks the bound carrier in both cases. An
engagement leaves it flying with no episode. A contact alone leaves it lost,
out of operation and with a recorded episode. No simulation rule changed.

At 1f07fce1, 34 freight and loss-gate tests passed. After selection against
origin/main, the focused station-route-traffic GPU rerun passed 49/49 checks
in 97.9 seconds, including the four freight checks through reload. This run
covered one of 144 probes. The reviewed-head smoke gate remains separate.
