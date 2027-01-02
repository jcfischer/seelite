# One market draw for industrial stock

Node #1810 keeps the docked convention: world seed determines the market
quote, while the system record seed still generates the system, carrier and
voyage. Freight snapshots now require that quote seed. Production receives
the same seed, and its cached markets distinguish quote seeds as well as
system records and station keys. The worker receives the already materialized
snapshot; it makes no second market draw.

No rate, recipe, priority, recovery period, price function, generator version
or save schema changes. Existing loads keep their saved manifests, deficits
keep their units and dates, and settlement remains once per booked load.
The old report in `docs/receipts/node-1468-industry.md` is unchanged.

## Reproduction and revisions

The starting revision was `f568659f955745a416f3b5f3fa5246fb40419baa`.
`bun scripts/measure-industry.ts > /tmp/node1810-before.json` reproduced the
saved two-tonne Machinery deficit at seed 47, galaxy 0, system 2, departure
1042.2672187210992 s. Both guided and free arms showed 3 t to the pilot but
quoted and loaded 8 t for freight. The visible shelf then clamped to zero.

The same-station replay `/tmp/node1810-seed-repro.ts` was also run against the
original three core stock modules and the corrected modules. At the same
station, 1042.2672187210992 s, epoch 0 and 2 t deficit, its console / planner /
worker-input / refinery readings are 3 / 8 / 8 / 8 before and 3 / 3 / 3 / 3
after. Both runs use the actual docked context method and market screen. The
console's 62.2 Cr ask and 54 Cr bid are identical. Commands were
`SEED_BASELINE=1 bun /tmp/node1810-seed-repro.ts` with the original core and
`bun /tmp/node1810-seed-repro.ts` after restoring the correction. Results are
`/tmp/node1810-same-station-before.json` and
`/tmp/node1810-same-station-after.json`.

The failing test was committed first at
`aab9e8a3c5578a2deb8e1bd4b6332d7674998910`. Its output is
`/tmp/node1810-red.log`: one passing negative control and five failures,
including expected 3, received 8 for both planner stock and worker input.
The implementation and browser assertions are at
`258ac746c84bcb9ce17d3f4e46b07284ae9a8061`.

`tests/industry-market-seed.test.ts` drives the actual docked context method
and market screen, dispatch, refinery input reader and module worker. It keeps
a rejected record-seed control returning 8 t. The passing case returns 3 t,
loads 3 t and leaves zero. A 2 t hold leaves 1 t. Empty shelves dispatch an
empty authoritative manifest. Other cases cover a refinery in another system,
galaxy 3, recovery across market periods, reload, cache isolation, and an old
8 t manifest that survives loading and delivers exactly once.
It also runs the complete fixture used by the industrial browser journey.

## Comparable measurement arms

Measurement fixture version 2 uses world-seed quotes in its current console,
census and recovery readings. The `market` column remains the historical
record-seed diagnostic; `cockpitMarket` is the pilot-facing column. The greedy
upgrade reference retains its original income and fitting convention and now
identifies it in `quoteAuthority`. The full yard catalogue deliberately keeps
its catalogue fixture so identical stock can still quote all 164 module rows.
The actual docked yard journey uses world-seed quotes.

The original supply fixture happened to load Machinery after other priority
goods. Under the corrected draw that same initial route can select ore
instead. Version 2 therefore declares a 63 t Machinery demand at its receiving
refinery before the initial dispatch. This is fixture input, not a gameplay
priority or balance change. Its seed, stations, carriers, voyage ordinals,
times, ore batch and loss/resupply operations are matched between revisions.

For the matched comparison, the three changed core stock modules were
temporarily read from the starting revision, the version 2 instrument was run,
and the edited modules were restored in an `ensure` block. This produced
`/tmp/node1810-before-v2.json`. The corrected run produced
`/tmp/node1810-after.json`. Both ran `bun scripts/measure-industry.ts` on this
host. `/tmp/node1810-after-original-instrument.json` retains the intermediate
comparison before changing console measurement convention. These are
deterministic outcome comparisons; the incidental single-run timings are not
performance claims.

The final rerun is `/tmp/node1810-after-final.json`. Its paired corpus, supply
report and yard catalogue are identical to the preceding corrected run.

## Eight-seed cockpit outcomes

Each arm follows the original six-hauler, 12-load sample and 24 pilot legs.
The table reports candidate cockpit earnings before and after the correction.
The freight-disabled control also remains unchanged for every seed.

| World seed | System | Before, Cr | After, Cr | Delta, Cr | Stockouts, both |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 2654435761 | 250 | 193.00 | 193.00 | 0 | 0 |
| 1013904226 | 25 | 121.20 | 121.20 | 0 | 5 |
| 3668339987 | 94 | 20.40 | 20.40 | 0 | 12 |
| 2027808452 | 36 | 172.90 | 172.90 | 0 | 8 |
| 387276917 | 52 | -14.30 | -14.30 | 0 | 25 |
| 3041712678 | 31 | 251.60 | 251.60 | 0 | 1 |
| 1401181143 | 146 | 612.60 | 612.60 | 0 | 24 |
| 4055616904 | 95 | 153.40 | 153.40 | 0 | 9 |

The median stays 163.15 Cr, compared with the unchanged disabled control's
170.40 Cr. Stockouts stay 84 in 4,800 quotes; six station-good pairs remain out
at the last visit. Maximum observed recovery stays 165 minutes, and total
waiting stays 415 minutes. All 192 fuel/service checks pass on both revisions.
No local pilot buys the first upgrade. The historical greedy reference's
median first docking-computer purchase stays 21.9164 minutes. Combat still
banks 85 Cr and exploration two kinds with zero Cr, on every seed.

With the measurement console using the actual cockpit convention, the guided
local and interstellar median margins are -2.85 and -1.45 Cr on both matched
revisions. The old receipt's -3.00 and -1.25 Cr describe its record-seed
measurement and are not replaced by these figures.

## Matched loss and resupply

The declared-demand system 59 route loads 35 t Machinery on both matched
revisions. Its next refinery-to-yard voyage has these outcomes:

| Arm | Alloys receipt before, t | After, t | Yard shelf before, t | After, t |
| --- | ---: | ---: | ---: | ---: |
| Delivered intact | 32 | 24 | 73 | 52 |
| Lost Machinery | 28 | 20 | 69 | 48 |
| Machinery replaced before production | 32 | 24 | 73 | 52 |

The loss still removes exactly 4 t from the next receipt. Replacement restores
the intact result; selling the missing Alloys at the yard also restores it
and retires the dated notice. Reload and repeated unloading do not deliver a
second time. Return, downstream, unrelated-system and second-propagation
notice lists stay empty. The absolute -8 t receipt and -21 t shelf deltas
reflect the corrected stock draw, not a rate adjustment.

The separate system 2 mixed-grade production fixture loses 5 t Machinery
instead of 10 t and resupplies 13 t instead of 6 t. Its controlled mixed batch
still consumes 1 t Machinery and 5 t ore, stocks 3 t Alloys and retains 0.1 t.
Its zero-Machinery arm still makes only the 0.5 t background output.

The sale fixture now carries 5 t instead of 10 t. At identical quantities and
stock the world-seed quote is unchanged: Machinery pays 61.8 Cr/t and rich
metallic ore 10.7 Cr/t. Therefore its total proceeds change from 618 to 309 Cr
and 107 to 53.5 Cr. These fixtures omit mining, combat and travel time.

## Yard prices and safeguards

The world-seed yard journey is identical before and after. The Freighter's
net bill stays 48,300 Cr with no personal materials, 48,189 Cr with 3 t Alloys,
and 47,781 Cr with the complete personal bill. Resale stays 62,100 Cr; the
corresponding round trips lose 9,200, 9,197 and 9,181 Cr. Cancellation returns
exactly 3 t across reload and a repeated order is refused. The seven-hull,
164-module catalogue comparison is also byte-for-byte identical.

Empty essential-material shelves still permit the cargo scoop, docking
computer and rescue berth. A Freighter without supplied materials still
refuses with `insufficient-shelf`. The negative-stock control, fuel checks,
conservation, no-profitable-resale, duplicate purchase, loss, collection and
settlement checks remain active. No balance adjustment was made. These finite
samples expose changed route quantities but do not establish that any rate
needs tuning; any such proposal remains separate approval work under #1428.

## Verification

The first browser invocation stopped at `spawnSync ps EPERM` before a browser
launched. The authorized host rerun used ANGLE Metal on Apple M5 Pro and reached
the guided job, then exposed an `insufficient-shelf` in the older journey
fixture: its pilot bought Machinery after a commercial load had emptied the
origin. `/tmp/node1810-journey-red.log` captures the added headless reproduction.
The fixture now buys before departure, so the freighter uses the remaining
stock. `/tmp/node1810-journey-green.log` reports eight passing tests and 62
assertions. No shelf grant, stock cap or rate was changed to make it pass.

The diagnostic full selector selected 104 of 150 probes, recorded in
`/tmp/node1810-selection.log`. This is impact reporting, not authorization to
run the full suite. Only the node's two probes and required smoke gate run.
The standing ten-minute gap between GPU lock acquisitions is observed.

The initial four-probe smoke run at `b8234b32c30c2084a575387afab8cc6297cf2666`
passed boot, production boot and live cockpit. Its new shelf read happened
while freight catch-up was pending. The probe now advances the real Traffic
barrier before reading the cockpit; it does not bypass that barrier. The
subsequent sequential two-probe run at
`7a477aa8acd4e3be5454dbc8bac6871b34d18620` showed the actual shelf and ledger
agreeing at 3 t before, 3 t loaded and zero after. Its reload assertion then
exposed a locator bound to the closed page, now resolved against the new page.
Raw output is `/tmp/node1810-node-probes.log`; the earlier smoke output is
`/tmp/node1810-smoke-before-barrier.log`.

Station traffic's asynchronous selection fixture moved from system 0 to
system 2. Under the old draw system 0 had a 1 t Machinery incident; the
corrected draw has no eligible consignment there. System 2 has a Machinery
consignment under both conventions. This availability change is retained,
not patched by inventing cargo or expanding eligible goods. The comparisons
are `/tmp/node1810-worker-fixtures-before.jsonl` and
`/tmp/node1810-worker-fixtures-after.jsonl`. The worker regression also requires
a non-null selection.

The docking replay now compares the whole freight state at the same clock:
the saved checkpoint advanced to the observed reload time versus the actual
reloaded world. Previously it compared different times. A one-second control
in `/tmp/node1810-recovery-reload-control.json` changes origin ore from -50 to
-49 through recovery while retaining the same 55 t delivery and cursor.
Full-state equality remains required; no duplicate credit is allowed.

The final browser gate ran on
`796a57020a239fd75fd9bb669dd2196b21a3ea01`:

```sh
npm run probe:select -- --base origin/main --head HEAD
PROBE_CONCURRENCY=1 npm run probe:smoke -- --base origin/main --head HEAD
```

It passed 5/5: industrial journey, station route traffic, boot, production
boot and live cockpit. This is selected coverage, not a full-suite pass.
The renderer was ANGLE Metal on Apple M5 Pro. Output is
`/tmp/node1810-smoke-final.log`; selection is
`/tmp/node1810-selection-final.log`. The full industrial journey reloads with
51,504.32 Cr, versus the historical receipt's 51,499.22 Cr. Its pilot buys one
Machinery tonne before departure, leaving 34 t for the freighter. Its intact,
missed and repaired yard receipts are 23, 20 and 23 t, and the corresponding
shelves 51, 48 and 51 t. These differ from the separate 35 t controlled supply
comparison above because the pilot competes for the same stock.

The required host command was started once:

```sh
npm test && MUTATION_CONCURRENCY=4 npm run test:mutation:changed
```

The full unit run reported 13,285 pass and five failures across 781 files,
with 222 snapshots and 20,396,893 assertions. All five failures were in the
affected measurement-fixture tests: the old 8 t load expectation in
`tests/launchtrade.test.ts`, two old-stock arrangements in
`tests/supply-step.test.ts`, and the old journey quantities and cash in
`tests/yardflight.test.ts`. The supply cases now arrange a two-tonne residual
against the actual load and leave exactly one tonne of origin stock. Their
settlement, notice, cost-basis and duplicate-refusal assertions remain.

After those test-only corrections, this focused command passed 21/21 with
184 assertions:

```sh
bun test tests/launchtrade.test.ts tests/supply-step.test.ts tests/yardflight.test.ts
```

The full suite was not repeated. All other test files passed in that run.
Because its unit exit stopped the `&&` chain, the mutation phase was resumed
separately on the clean committed head
`b47396aa4f5012c77fb78394b80377b622c4539f`:

```sh
MUTATION_CONCURRENCY=4 npm run test:mutation:changed
```

It passed: four runtime files, six mutants, zero survivors and zero timeouts.
Output is `/tmp/node1810-mutation.log`; reports were retained at
`/tmp/node1810-mutation-reports/index.html`. The full unit output is
`/tmp/node1810-full-tests.log`, and the corrected-file output is
`/tmp/node1810-corrected-files.log`. The new seed regression separately passes
8/8 with 65 assertions in `/tmp/node1810-regression-final.log`.

`npm run build`, `npm run format:check`, `npm run lint` and
`npm run lint:comments` all pass on the final code and test changes. Their logs
are `/tmp/node1810-build-final.log`, `/tmp/node1810-format-final.log`,
`/tmp/node1810-lint-final.log` and `/tmp/node1810-comments-final.log`.
`origin/main` remains an ancestor of the branch; no fetch or base merge was
needed. The last receipt commit changes prose only.

## Sage round 1 follow-up

Review of `7dfeac9d8ff1083493bad21c3793d697110a0f7f` found two duplicated
fixture inputs and one redundant expectation wrapper. All three findings are
addressed at `26d08804b054ea51479cddaf95b690757bcc55b4`.
`INPUT_DEMAND_T` now supplies both the receiving refinery's initial demand and
the reported input. `marketSeedDeficits`, beside `freightVoyage`, supplies the
same dated origin and destination deficits to the browser checkpoint and the
unit regression. Each caller retains its own clock. The freight-loss
expectation now takes `Object.fromEntries` directly.

Before and after the extraction, this affected-file command passed 93 tests
with 615 assertions:

```sh
bun test tests/industry-market-seed.test.ts tests/supply-step.test.ts tests/industry-balance.test.ts tests/yardflight.test.ts tests/unload-freight.test.ts
```

Output is `/tmp/node1810-review-before-tests.log` and
`/tmp/node1810-review-after-tests.log`. The checkpoint, supply report and full
industrial journey were serialized before and after with this command,
redirected respectively to `/tmp/node1810-review-before.json` and
`/tmp/node1810-review-after.json`:

```sh
bun -e 'import {marketSeedCheckpoint, industrialJourney} from "./scripts/lib/industrial-journey"; import {supplyStepReport} from "./scripts/measure-supply-step"; console.log(JSON.stringify({checkpoint:marketSeedCheckpoint(),supply:supplyStepReport(),journey:industrialJourney()}, (_,v) => typeof v === "bigint" ? v.toString() : v));'
cmp /tmp/node1810-review-before.json /tmp/node1810-review-after.json
```

The comparison exits zero: the fixture outputs are byte-identical. Existing
measurements above are unchanged.

On the committed follow-up revision, selection ran before browser work:

```sh
npm run probe:select -- --base origin/main --head HEAD
PROBE_CONCURRENCY=1 npm run probe:smoke -- --base origin/main --head HEAD
```

The diagnostic selector reports 104 of 150 probes. The smoke gate passed
5/5 in 382 s: industrial journey, station route traffic, boot, production
boot and live cockpit, on ANGLE Metal / Apple M5 Pro. This is selected
coverage. Logs are `/tmp/node1810-review-selection-final.log` and
`/tmp/node1810-review-smoke.log`.

The required host command then ran once on that same revision:

```sh
npm test && MUTATION_CONCURRENCY=4 npm run test:mutation:changed
```

It exits zero: 13,290 tests pass across 781 files, with zero failures,
222 snapshots and 20,396,911 assertions. Mutation checks cover four runtime
files and kill all six mutants, with zero survivors and zero timeouts.
Output is `/tmp/node1810-review-full-tests.log`; reports are retained at
`/tmp/node1810-review-mutation-reports/index.html`.
Build, formatting, lint and comment lint also pass; logs are
`/tmp/node1810-review-build.log`, `/tmp/node1810-review-format.log`,
`/tmp/node1810-review-lint.log` and `/tmp/node1810-review-comments.log`.
`origin/main` remains an ancestor. The final receipt commit changes prose only;
the supervisor still owns pushing and opening the pull request.

The worktree remains available to the supervisor for pushing and review.
