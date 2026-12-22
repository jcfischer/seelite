# Node #1435 — optional career investigations

Authority: [Missing freighter, stage 1, D34](https://github.com/jcfischer/seelite/issues/563)
and node #1435's principal instruction to deliver autonomously, with the stated
defaults: first banked promotion per career, existing cockpit controls, and
attack direction estimated only from recorded bearings. The supervisor should
carry this authority and the defaults into the PR.

Reports in the cockpit Journal offer a market comparison at trade rung 1, a
beacon interpretation at exploration rung 1, and damage reconstruction at combat
rung 1 after flown identification. The action handler rechecks the banked record
and incident identity. Pending credit grants nothing. No job access, prices,
payouts, hostility, flight model or saved schema changes.

Default: Market quotes are session observations of the visible docked Market,
because the existing save has no historical market-quote domain. Each quote names
its source and observation time. Without a quote, the report identifies the
shipment origin and explicitly leaves current stock unknown. Reloading loses
session quotes and interpretations; it preserves the original incident and clues.

Default: Beacon interpretation chooses the containing half of the stored sweep
band, because that halves uncertainty without making a target or changing the
original sensor observation. Repeated actions do not repeatedly halve it.

Default: Damage reconstruction reports inconclusive, because the production
incident stores pirate damage and an unidentified attacker but no observed
bearings. It does not invent a direction or identify an unseen attacker.

Default: Keep the incident report available after identification until resolution,
because damage reconstruction is an action on the report after approach.

Verification includes the production report and handler with banked records in
`tests/missing-shipment-careers.test.ts`, including no careers, each career, all
careers, pending credit, exact trade credit, stale identity and a novice's ordinary
proximity identification and scoop recovery. Existing clue, pickup, report-view
and import-cycle tests also cover the change.

The implementation uses the existing cockpit button styles. Merge remains held
for the principal's visual judgment and approval of the changelog sentence.
Sage review and PR creation belong to the supervisor under this worker's SOP.

## Verification receipt

- The required full host run passed: 9,307 tests, zero failures, 560 files
  (`/tmp/node-1435-full.log`). This ran once before the mutation-driven assertion
  additions. The final affected run passed 66 tests with six snapshots across
  the career, clue and shipment-rendering files
  (`/tmp/node-1435-final-focused.log`). The broader focused run also covered
  request views, pickup and static import cycles.
- The final changed-line mutation run passed: four files, 210 mutants, zero
  survivors (`/tmp/node-1435-mutation-pass.log`). The runner excludes the browser
  orchestrator under its existing policy. Two boundary-comparison mutants are
  annotated equivalent: either uncertainty half contains a wreck exactly on the
  shared boundary. The 208 other mutants were killed.
- Final typecheck, build, comment lint and changed-file formatting passed.
  Build and lint logs are `/tmp/node-1435-build-final.log` and
  `/tmp/node-1435-lint-final.log`.
- The extended hardware ladders probe passed on its own and in both selected
  smoke runs. It compares rung zero, pending credit, the first trade bank and
  mixed careers on the same real incident, then approaches the wreck through the
  production identification handler and checks inconclusive damage interpretation.
  The standalone log is `/tmp/node-1435-probe.log`; cockpit captures are
  `/tmp/seelite-564-evidence/04-career-investigations.png` and
  `/tmp/seelite-564-evidence/05-career-damage.png`.
- Browser selection was inspected (`/tmp/node-1435-selection.log`). The smoke
  gate selected production boot, boot, live cockpit and ladders, not the full
  suite. The first run passed 4/4 (`/tmp/node-1435-smoke.log`). The final-source
  run passed 3/4: boot crashed with Playwright's “JSHandles can be evaluated only
  in the context they were created” error, while all other probes passed
  (`/tmp/node-1435-smoke-final.log`). The required exact, isolated rerun passed
  1/1 in 216 seconds (`/tmp/node-1435-boot-alone.log`), classifying the crash as
  a flake under the repository SOP. No browser assertion or window was weakened.

Default: Use the existing Journal report controls and literal action labels,
because this slice adds optional interpretations to information already heard.
The remaining human gates are Sage review on the supervisor's PR, principal
visual approval, and approval of the new changelog sentence. No push, PR, graph
mutation or merge was performed by this worker.

## Sage round 1 repair

The trade interpretation now copies the origin observation's recorded source
and age, including the relaying carrier when that is how the report arrived.
This applies both without a visited quote and alongside a supplier comparison.
The regression first failed with an expected source of “ZAERERLE refinery report,
relayed by AD-77, 60s old” and an actual source of only “refinery report”
(`/tmp/node-1435-r1-red.log`). The rendered Journal snapshot follows the corrected
provenance.

Pending-credit coverage now constructs production `PendingCredit`, leaves the
banked record at zero, then uses `bankOnDock` to cross the exploration and combat
thresholds. Combat is checked through the action handler after approach, before
and after banking. There is no synthetic unread `pending` input property.

Default: Use the first recorded report or relay observation for origin provenance,
because that observation already owns the source and timestamp.

The optional cache, quote-capture and galaxy/name-lookup suggestions are deferred:
they require verification of runtime Operational condition and cache invalidation
beyond this provenance repair. The optional report-type separation and action-renderer
extraction are also deferred: they change structure without changing the faulty
result, and existing clue-only rendering callers would need migration. No
performance improvement is claimed.

Round 1 verification: the full host suite passed 9,319 tests in 560 files, zero
failures (`/tmp/node-1435-r1-full.log`). The final focused run passed 67 tests
and six snapshots (`/tmp/node-1435-r1-focused-final.log`), using the repository's
60-second timeout after an earlier default-five-second clue test timed out.
Build, typecheck, changed-file formatting, comment lint and `git diff --check`
passed. The hardware ladders probe passed 1/1 in 69 seconds
(`/tmp/node-1435-r1-ladders.log`). The mutation and smoke runners require a clean
committed checkout, so their final evidence follows in a receipt-only commit.

The final mutation gate passed: four files, 222 mutants, zero survivors
(`/tmp/node-1435-r1-mutation-final.log`). Its first run found two missing source
selection assertions; the added sweep-before-report test kills both. That final
career test run passed 25 tests and four snapshots
(`/tmp/node-1435-r1-order.log`); the full-suite count above precedes this one
additional test. Final typecheck also passed.

The selected smoke gate ran boot, production boot, live cockpit and ladders;
it passed 2/4, with boot and live cockpit classified as crashes
(`/tmp/node-1435-r1-smoke.log`). Boot passed its exact isolated rerun in 269
seconds (`/tmp/node-1435-r1-boot-exact.log`). An earlier shorter `boot` filter
also selected production boot and was not an isolated boot result.

Live cockpit's first isolated rerun timed out at the narrow combat startup wait
(`scripts/probe-live-cockpit.mjs:1250`, `/tmp/node-1435-r1-live-alone.log`);
its second timed out at the earlier combat startup wait (line 970,
`/tmp/node-1435-r1-live-final.log`). Both followed passing desktop cockpit
assertions. The identical probe passed on a source snapshot of `origin/main` at
`75f6581467b7e757f0569a937a47601fb949824c` in 130 seconds
(`/tmp/node-1435-r1-live-base.log`). That snapshot reused only the unchanged
public assets and dependencies. No branch was switched, and no browser assertion
or timing window was changed.

The final isolated branch attempt also timed out at line 970 in 97 seconds
(`/tmp/node-1435-r1-live-last.log`). The live-cockpit browser gate therefore
remains unresolved; the base comparison does not establish a base failure and
this receipt does not classify live cockpit as a proven machine flake. No
quarantine or waiver was added. Principal visual approval and the supervisor's
review remain required.

## Sage round 2 repair

The trade gate and result now share one origin-observation lookup. The career
tests share one typed shipment-patch fixture for approached and resolved cases,
with the existing assertions and snapshots preserved. The receipt now uses
“payouts”, “Operational condition” and “source snapshot” for the intended senses.
All five round 2 findings are addressed; no gameplay default changed.

Round 2 verification on source commit `b8f3ecf9`:

- The existing career tests passed before and after the refactor: 25 tests,
  four snapshots and 105 assertions. Logs: `/tmp/node-1435-r2-before.log` and
  `/tmp/node-1435-r2-focused.log`. No assertion or snapshot was changed.
- Typecheck, build, comment lint, changed-file formatting and `git diff --check`
  passed. Logs: `/tmp/node-1435-r2-typecheck.log`,
  `/tmp/node-1435-r2-build.log` and `/tmp/node-1435-r2-lint.log`.
- The full host suite ran once: 9,319 passes and one failure across 560 files
  (`/tmp/node-1435-r2-full.log`). The worker-stall assertion in
  `tests/field-flight-collision.test.ts:69` measured 141 ms against a limit of
  131 ms. This test and its production modules have no diff from `origin/main`.
  Its isolated rerun passed on this branch (427 ms inline, 56 ms worker,
  `/tmp/node-1435-r2-branch-timing.log`) and on a source snapshot of
  `origin/main` (466 ms inline, 42 ms worker,
  `/tmp/node-1435-r2-base-timing.log`). These isolated passes do not establish
  a base failure or turn the full run into a pass. No limit was changed.
- The changed-line mutation gate passed: four files, 212 mutants, zero
  survivors (`/tmp/node-1435-r2-mutation.log`). It ran after the clean repair
  commit because the runner requires a committed checkout.
- Browser selection was inspected (`/tmp/node-1435-r2-selection.log`). The
  required hardware ladders run passed 1/1 in 70 seconds
  (`/tmp/node-1435-r2-ladders-host.log`). The first sandboxed attempt waited
  for the shared lock, then stopped at its process preflight with `ps EPERM`;
  it supplied no browser verdict (`/tmp/node-1435-r2-ladders.log`).
- The hardware smoke gate passed 4/4: production boot, ladders, boot and live
  cockpit (`/tmp/node-1435-r2-smoke.log`). This is selected coverage, not a full
  browser-suite pass. The current live-cockpit pass supersedes the unresolved
  browser result recorded for round 1. Principal visual approval and the
  supervisor's review remain required.

No findings were declined. No push, PR, graph mutation or merge was performed.
