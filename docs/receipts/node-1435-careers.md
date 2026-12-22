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
reward, hostility, flight model or saved schema changes.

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
