# Node #1455: yard reservations in commander checkpoints

One optional project per real shipyard binds galaxy, station and intended hull.
Deposits use `sendToCustody`; returns use `receiveCustody`. Both retain the
native mass and exact acquisition basis. A purchase consumes the reserved
material first and leaves surplus reclaimable, without a new acquisition or
trade profit. Transactions use the shared save-before-adopt commit and its
pending/uncertain lock.

The checkpoint writer uses schema 26 so older writers refuse a save containing
yard custody rather than discard its entitlement. All previously accepted
versions through 25 still load. Reading an old record does not write it or add
a yard field. There is no destructive migration.

## Defaults

- Default: one open project per commander per real yard, because its stable
  galaxy/station identity bounds the catalogue without a second storage limit.
- Default: cancel before changing the intended hull, because deposits belong to
  that bill and never transfer between yards.
- Default: keep a return-only project until its last share is reclaimed,
  because a failed purchase or surplus must not destroy goods or basis.
- Default: bound deposited plus reclaimable shares by the intended hull's bill,
  because this feature reserves order materials rather than personal storage.
- Default: use the current quote at purchase and consume deposits first,
  because a saved project grants material custody, never a saved price.
- Default: one native tonne or the remaining fraction per button press,
  because the existing cockpit button grammar can handle partial deliveries.
- Default: keep `Game.yardManufacture` false, with no URL switch, until the
  balance review on node #1428. The probe enables this internal field and
  exercises the same production transaction path.
- Default: write schema 26 and retain legacy reads through 25, because an older
  writer must not silently discard newly saved custody. This supersedes the
  initial schema-25 choice in the implementation commit.

## Headless evidence

`tests/yard-custody.test.ts` drives production commerce, parser, envelope,
`SaveStore.commit` and the save-restore model. Real generated yards provide the
positive case and contrasting identities. It checks two distinct yards,
galaxy changes, partial deliveries, rounded deposit remainders and non-binary64
cargo sums, native fractional quantities, exact basis, surplus, repeat/refusal,
invalid identities, malformed sums, ownership shared with raw ore and refinery
custody, and failed purchases. Save-boundary traces check retries, uncertain
writes, late acknowledgement and death, including a death while a durable
commit is uncertain. Visible project/control text and hull-purchase commit
messages are checked alongside encoded state.

After the Sage round-1 fixes, the full `npm test` suite passed all 12,168 tests
with 0 failures across 724 files in 1,513.97 seconds (20,297,181 assertions),
following the initial 12,144-pass run whose two harness dependencies were
corrected.

The required changed-mutation command ran once. Its initial survivors drove
additional boundary cases and simpler code. Focused reruns against the final
source killed 587 mutants in custody, controls, commerce, holdings and the save
envelope, plus two in the station refusal sentence. There are no survivors,
timeouts or runtime errors in those reports. Two equivalent mutations are
explicitly ignored: a typed, already-accepted discriminant and a display
selector whose alternative uses the same mass scale. The commodity-pools
change only exports its existing minimum helper and adds no mutable expression.
Final mutation report sources match the runtime files byte for byte.

Typecheck, production build, formatting, both lint commands and launcher wiring
passed. Every built file is within the existing 25 MiB asset limit.

## Browser evidence

The save contract extends `scripts/probe-save.mjs` through
`scripts/lib/yard-save-probe.mjs`, using the normal hardware launcher, checkout
guard, IndexedDB, production cockpit buttons and commit wiring. Its legacy
fixture is `tests/fixtures/save-generator-v7-relocated-shipyard.json` (seed 47).
The partial project starts with 1.5 t Alloys acquired for exactly 17.3 Cr,
deposits in two real clicks, reloads, visits another system and returns. It
compares exact encoded shares, physical basis, ownership pools, cash and
banked trade after returning.

<!-- glossary-ignore: Log -->
After the Sage round-1 fixes, `npm run probe:one -- save --show-output --log /tmp/node1455-probe-save-round1.log`
passed 48/48 checks in 560.0 seconds, peak load 9.5 on 18 cores (following the
initial `e73b5d8c` pass of 48/48 checks in 578.6 seconds at peak load 12.6).
The verified renderer was ANGLE Metal on Apple M5 Pro.
The legacy fixture booted with `fault: null`, hull courier and no project.
Real clicks deposited 1 t then 0.5 t into a freighter project at
`21:station-shipyard`. The visible balance was “Alloys: 1.5 t deposited”.
After reloading, the ship traveled 21 → 128 → 21 within its tank
budget. The returned project, basis, pools, cash and banked trade exactly
matched the saved partial project. Its encoded Alloys share retained total and
known mass `b71b@1079`, unknown mass `0`, and cost `41fe8800000000c35@2108`.
The yard section took 121.920 seconds, of which the two real deposit clicks and
their durable acknowledgements took 121 ms.

The earlier hardware attempt reached the legacy fixture check but hit the
600-second runner limit at peak load 23.1. The rerun reused already-restored
docked sessions rather than flying two duplicate docking runs, and added phase
timings and a bounded button wait. No gameplay assertion or runner deadline was
relaxed. A preceding sandboxed attempt could not run the launcher's `ps` check;
the hardware runs used the normal launcher with sandbox escalation.

The mandatory selector reports all 144 probes because the shared contract roots
and Game wiring changed. The worker contract restricts execution to relevant
probes, so this worker runs only `save`; it makes no full-suite or PR-smoke
claim. Sage, the reviewed-head smoke gate, push and PR creation belong to the
supervisor. Visual judgement remains the principal's gate. This internal,
off-by-default change is not a major public changelog entry under
`src/changelog.ts`'s definition.

## Retained evidence and checkout

Probe outputs and final mutation JSON live outside ignored worktree folders at
`/Users/fischer/work/evidence/seelite-node-1455/` and `/tmp/node1455-probe-save-round1.log`.
The current worktree remains needed for the supervisor's required validation
and push. No extra worktrees were created; the normal probe runner owns its
temporary server cleanup.
