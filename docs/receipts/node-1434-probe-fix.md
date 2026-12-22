# Node #1434 probe correction

The Requests fixture approached one carrier but materialized several nearby
contacts. Production correctly relayed the refinery report through the first
eligible local carrier; the fixture expected the approached carrier instead.
It now derives its expected speaker from the local carriers actually in contact
before stepping acquisition. It does not read the saved observation to choose
that expectation. Source, original observation time, narrowing, Communications,
and absence of a job or wreck target remain asserted.

The authored contract is [Missing freighter, stage 1, D34](https://github.com/jcfischer/seelite/issues/563)
and node #1434's defaults: existing text and region presentations; a carrier
relays the refinery report under its original timestamp without claiming to
witness the attack; the beacon uses existing sweep uncertainty with a stable
offset containing the wreck. This correction changes none of those defaults.

Verification uses the hardware renderer through `npm run probe:one`, separately
for Requests and System Sweep. Sweep passed 24/24 checks after merging the
already-fetched `origin/main`; its reported page error did not reproduce.
Requests reproduced 74/76 before the fixture correction and passed 76/76 after
it. These are two focused probe runs, not a full browser-suite pass. The focused
headless run passed 44 tests across the clue, request-view and beacon-view files.
The full `npm test` run passed 9,270 tests across 557 files with no failures.
Typecheck, probe formatting and probe lint passed. The chained mutation command
required a clean committed checkout. After committing the correction,
`MUTATION_CONCURRENCY=4 npm run test:mutation:changed` passed: six files, 280
mutants, zero survivors. Browser modules were skipped by the runner's existing
policy. This final receipt update changes prose only.
