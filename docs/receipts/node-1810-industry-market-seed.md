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

Final browser and host-gate results will be recorded here after execution.
The worktree remains available to the supervisor for pushing and review.
