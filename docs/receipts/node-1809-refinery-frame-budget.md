# Refinery catch-up frame attribution, node #1809

On the measured Apple M5 Pro, no repeatable increase in late frames was
observed against control. Keep the existing scheduler for this node on that
evidence. Slower hardware is untested; this result does not establish that
the extra replay work fits its frame budget. All 5,760 rendered-flight intervals stayed below 25 ms; the
maximum was 18.70 ms in both arms. Docked baseline authority work still causes
large gaps, and this node does not claim to repair that separate cost.

## Method

The reference is 16.7 ms, with a separate count above 25 ms. Neither threshold,
the simulation rate nor graphics quality changes. The instrument uses hardware
Chromium, high quality, AA off, 1440 × 900 and DPR 2. Seed 47, galaxy 0,
system 2 supplies the same completed Machinery shipment in each arm. One or
four refineries have 30 days to replay: 1,440 or 5,760 production runs.

The control has the exact industrial world already settled to the same target.
The replay has the older commerce world and the same live target clock. Expected
worlds are prepared in a separate Bun process, so checking equality does not warm
the browser's refinery caches. Both arms warm 120 callbacks before sampling. Flight blocks frame the refinery
co-moving at its aperture plane plus eight
station radii (3.596 km here), checking range and angle with the shared framing
tolerances. The initial pose is restored with the target clock. Separate docked
blocks reach the refinery through the
live restore protocol. Their Market tab must quote before sampling, refuse a
context while replay is pending and quote again after settlement. The live game
clock must then advance in both paths.

Six pairs per refinery count and scene alternate control/replay and replay/control.
The refinery counts and scenes also alternate order between pairs. Each block
records 240
complete rAF timestamp intervals, callback wall-time gaps, every authority call,
every production iterator step and its finalization, load immediately around the
sample, quote-resumption time and clock-resumption time. A separate diagnostic
block is CPU-profiled and excluded from the comparison. Static docked rendering
may reuse its last 3D frame; simulation calls and the advancing clock establish
that this path remains live. Flight blocks additionally require rendered-frame
progress throughout the sample. The docked comparison does not stand in for
rendered-flight performance.

Cadence intervals are attributed to the preceding callback's work. The matched
replay-phase comparison includes the interval following the last replay step.
The fixed full window also includes the recovery tail. Every interval above
16.7 ms, its index and its authority calls are retained in the raw block, as are
all callback gaps and both overrun counts. Raw blocks are appended immediately;
a failed block is saved before the instrument stops. Timing failures are not
silently omitted. Non-isolated browser timer resolution limits individual
sub-millisecond step readings; slice totals are the stronger cost measure.

## Deterministic regression

`tests/refinery-frame-budget.test.ts` drives the real month-long iterator with a
controlled monotonic clock. A step costs three elapsed-time budgets. The live
scheduler must finish that atomic step, yield immediately, make progress in
subsequent slices and finish with exact serialized equality to uninterrupted
simulation. It may exceed its soft budget by its final atomic step; it may not
start another step after exhausting the budget. The source world stays unchanged.

The failing frozen-clock control lets the real scheduler continue through its
count limit despite an expensive step, and the same budget assertion rejects it.
As an additional fault check on the earlier in-session version of this test,
temporarily removing the elapsed-time guard made both one- and four-refinery
cases fail; restoring it passed. The fixture was subsequently extracted and the
frozen-clock control revised, so that fault log does not claim to run the final
test file. A Game-level case
also checks the held clock, stale quote guard and eventual resumed step with
expensive production throughout. Existing catch-up tests retain reload,
source/target replacement, count-limit and transaction guards.

## Evidence

Measured revision: `09130383b75d9ec5afd72d3d099c1f1655cf2359`.
Base: `408d53496a3a84073969b760c7d8330c4c3ff93e`.
The branch changes no `src/` file. The production scheduling body also remains
unchanged from the earlier catch-up implementation at
`68d0a01057fbfeca4655fe8c6b9aea3ecd84c22f`. The scoped source diff is retained
in `/tmp/node-1809-scheduler-history.diff`; only the unrelated assault import
and method were added between that revision and this base.

Apple M5 Pro, 18 cores, ANGLE Metal hardware renderer, render scale 1. All
blocks reported zero shader/page errors, exact serialized equality and resumed
game time. Every flight block drew 240 frames; every docked block reused its
static 3D frame (0 new draws). This separates the rendered-flight claim from
the docked callback/quote claim. The GPU lock was exclusive; no tests or model
reviews ran alongside collection. One-minute load immediately around blocks
ranged 2.00–5.73, with p50 3.03.
The host was not otherwise completely idle. The separate profile covers only one four-refinery flight replay, not the
docked path or whole-host load. That browser profile spent 3.010 of 4.565 sampled
seconds idle.

The command exited 0 with 48 valid blocks: six blocks, 1,440 intervals per
scene/count/arm, 11,520 intervals in total. Percentiles below use nearest rank.
Strict counts above 16.7 retain floating-point/timestamp boundary jitter; no
tolerance was added. The paired 25 ms counts and replay-phase distributions
carry the late-frame comparison, rather than calling every 16.7 ms fluctuation
an effect of production.

### Complete sample windows

| Scene | Refineries | Arm | n | p50 ms | p95 ms | Maximum ms | >16.7 | >25 |
| --- | ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| flight | 1 | control | 1440 | 16.70 | 17.80 | 18.70 | 787 | 0 |
| flight | 1 | replay | 1440 | 16.70 | 17.80 | 18.70 | 713 | 0 |
| flight | 4 | control | 1440 | 16.70 | 18.10 | 18.70 | 704 | 0 |
| flight | 4 | replay | 1440 | 16.70 | 17.70 | 18.70 | 734 | 0 |
| docked | 1 | control | 1440 | 16.70 | 50.00 | 67.80 | 947 | 385 |
| docked | 1 | replay | 1440 | 16.70 | 50.10 | 67.90 | 934 | 352 |
| docked | 4 | control | 1440 | 16.70 | 50.10 | 85.10 | 928 | 377 |
| docked | 4 | replay | 1440 | 16.70 | 50.00 | 83.30 | 834 | 241 |

### Replay phase, with the same frame indices in control

The phase includes the interval after finalization and adoption. It contains
23 intervals per one-refinery replay and 91 per four-refinery replay, including
the done call; it excludes setup interval 0. The full-window table above also
contains the recovery tail.

| Scene | Refineries | Arm | n | p50 ms | p95 ms | Maximum ms | >16.7 | >25 |
| --- | ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| flight | 1 | control | 138 | 16.70 | 17.60 | 18.40 | 78 | 0 |
| flight | 1 | replay | 138 | 16.70 | 17.60 | 18.40 | 63 | 0 |
| flight | 4 | control | 546 | 16.70 | 18.10 | 18.70 | 262 | 0 |
| flight | 4 | replay | 546 | 16.70 | 17.80 | 18.70 | 284 | 0 |
| docked | 1 | control | 138 | 16.70 | 52.10 | 66.70 | 92 | 46 |
| docked | 1 | replay | 138 | 16.70 | 18.60 | 66.80 | 77 | 6 |
| docked | 4 | control | 546 | 16.70 | 50.30 | 85.10 | 365 | 151 |
| docked | 4 | replay | 546 | 16.70 | 18.30 | 83.30 | 274 | 6 |

### Every paired overrun delta

Replay minus control over all 240 intervals per block, pairs in collection order.

| Scene | Refineries | Extra >16.7, pairs 0–5 | Extra >25, pairs 0–5 |
| --- | ---: | --- | --- |
| flight | 1 | 15, -16, 1, -7, -34, -33 | 0, 0, 0, 0, 0, 0 |
| flight | 4 | -23, 15, -5, -18, 33, 28 | 0, 0, 0, 0, 0, 0 |
| docked | 1 | 10, -7, 1, 11, -11, -17 | -4, -8, -12, -2, -5, -2 |
| docked | 4 | -30, 20, -14, -24, -23, -23 | -25, -21, -24, -21, -21, -24 |

Flight full-window p95 deltas, replay minus control, were
`0.1, 0.0, -0.1, 0.1, 0.0, 0.9` ms for one refinery and
`-0.7, -1.0, -0.8, -0.6, 0.1, 0.8` ms for four (rounded to 0.1 ms).
They changed sign across pairs and were within 1 ms. The
one-refinery pooled p95 was equal; four refineries were 0.4 ms lower during
replay. This does not show a repeatable net replay-induced cadence penalty. In both
scenes replay holds normal simulation until it finishes, so both comparisons
measure the net live-path effect, not an isolated production cost. For example,
four-refinery flight authority p95 rises from 1.1 to 2.1 ms while cadence does
not worsen. Docked replay had fewer late intervals in every pair. This does not
mean refinery production makes normal trading faster.

### Callback gaps and work

Callback wall-time gaps reproduce the kind of reading used previously; they
include the timing of work within a refresh. They are kept separately from rAF
cadence. All individual gaps and overruns remain in the raw blocks.

| Scene | Refineries | Arm | n | Callback p50 ms | p95 ms | Maximum ms | >16.7 | >25 |
| --- | ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| flight | 1 | control | 1440 | 16.60 | 18.10 | 19.80 | 616 | 0 |
| flight | 1 | replay | 1440 | 16.60 | 18.10 | 20.80 | 631 | 0 |
| flight | 4 | control | 1440 | 16.60 | 18.20 | 20.80 | 629 | 0 |
| flight | 4 | replay | 1440 | 16.60 | 18.00 | 19.80 | 598 | 0 |
| docked | 1 | control | 1440 | 15.90 | 74.50 | 89.70 | 595 | 373 |
| docked | 1 | replay | 1440 | 16.60 | 73.80 | 99.40 | 609 | 339 |
| docked | 4 | control | 1440 | 13.10 | 74.20 | 96.80 | 588 | 374 |
| docked | 4 | replay | 1440 | 16.60 | 72.50 | 96.70 | 625 | 243 |

| Scene | Refineries | Arm | Authority calls | Authority p50 / p95 / max ms | Production steps | Step p50 / p95 / max ms |
| --- | ---: | --- | ---: | --- | ---: | --- |
| flight | 1 | control | 1440 | 0.70 / 1.10 / 1.50 | 0 | — |
| flight | 1 | replay | 1440 | 0.70 / 1.40 / 3.30 | 8640 | 0.00 / 0.10 / 0.70 |
| flight | 4 | control | 1440 | 0.70 / 1.10 / 1.60 | 0 | — |
| flight | 4 | replay | 1440 | 1.00 / 2.10 / 4.00 | 34560 | 0.00 / 0.10 / 0.60 |
| docked | 1 | control | 1440 | 0.00 / 56.40 / 72.70 | 0 | — |
| docked | 1 | replay | 1440 | 0.00 / 55.80 / 83.00 | 8640 | 0.00 / 0.10 / 0.70 |
| docked | 4 | control | 1440 | 0.00 / 56.20 / 72.60 | 0 | — |
| docked | 4 | replay | 1440 | 1.40 / 55.30 / 78.50 | 34560 | 0.00 / 0.10 / 1.00 |

The timer is not cross-origin isolated, so a zero-cost individual step means
less than the timer's resolution, not free work. Production-bearing calls and
finalization are retained separately in the raw data. Instrumentation overhead
is included in the live slice. Flight authority calls stayed at or below 4 ms.
Docked authority calls reached tens of milliseconds even in the control, where
there were no production yields. Those recurring control gaps occur without refinery production. Replay has
higher isolated authority maxima: 83.0 versus 72.7 ms with one refinery and
78.5 versus 72.6 ms with four. The 99.4 ms one-refinery callback maximum is at
the finalization/adoption call (pair 0, callback 22), as is the 96.7 ms
four-refinery maximum (pair 0, callback 90). These compound calls contain the
replay tail and resumed ordinary authority work. The present instrumentation
does not isolate how much of their excess is production, adoption or host
variation. All are disclosed; cadence maxima and paired late-frame counts do
not show a repeatable net increase. The full attribution is in
`/tmp/node-1809-peak-attribution.json`.

The separate flight profile samples freight reduction and stock recovery,
alongside scene traversal/render submission. Self-time does not prove those
helpers were called only by production. No throughput improvement is claimed
from the profiled timings, and the docked path was not CPU-profiled.

The [earlier measurement](https://github.com/jcfischer/seelite/pull/1796) reported
20.2/21.1 ms callback gaps with 2.3/3.5 ms peak authority work, without a matched
catch-up control. Here one-refinery callback maxima are 19.8/20.8 ms and
four-refinery maxima 20.8/19.8 ms (control/replay). Similar peaks occur without
replay, and the native cadence maximum is 18.7 ms in every flight arm. This is
a corrected attribution on this host, not a speedup claim against the old
harness or evidence for slower hardware.

### Completion and before/after stability

All six one-refinery replays took exactly 23 production/finalization calls,
and all six four-refinery replays exactly 91, in both scenes. The count limit
and refresh cadence account for approximately 0.38/1.52 seconds in flight.
The clock resumes without another production backlog. Docked quote time also
includes the ordinary authority/adoption/market path, which exists in control.

| Scene | Refineries | Arm | Resumption p50 ms | p95 ms | Range ms |
| --- | ---: | --- | ---: | ---: | --- |
| flight | 1 | control | 17.10 | 17.80 | 15.30–17.80 |
| flight | 1 | replay | 384.50 | 386.00 | 384.00–386.00 |
| flight | 4 | control | 17.50 | 17.80 | 16.90–17.80 |
| flight | 4 | replay | 1516.70 | 1517.70 | 1516.30–1517.70 |
| docked | 1 | control | 87.00 | 90.10 | 84.70–90.10 |
| docked | 1 | replay | 457.50 | 467.00 | 445.40–467.00 |
| docked | 4 | control | 86.80 | 97.10 | 80.00–97.10 |
| docked | 4 | replay | 1590.80 | 1596.10 | 1585.20–1596.10 |

Flight rows time authority readiness; docked rows time an actual non-null
market context with market rows. Separate clock-resumption readings are in
each block. The comparison below uses the first three and last three replay
blocks (720 complete intervals in each half per row). Scheduling is byte-for-byte
unchanged, so these are before/after stability checks at the retained revision,
not two competing scheduler implementations. Differences of 0.2–1.9 ms are
smaller than one refresh and the observed spread; call counts do not increase.

| Scene | Refineries | First-half completion p50 ms | Last-half completion p50 ms |
| --- | ---: | ---: | ---: |
| flight | 1 | 384.50 | 384.80 |
| flight | 4 | 1516.70 | 1516.90 |
| docked | 1 | 456.20 | 457.60 |
| docked | 4 | 1589.00 | 1590.90 |

The required headless industry corpus also exited 0. Its one-refinery month
ran 1,440 production events; live catch-up used 23 slices, 16.32 ms total CPU
time and a 1.25 ms maximum slice, with equivalent serialized output. This is
one headless corpus run, separate from the six-pair hardware comparison.

### Exact commands and local artifacts

Selection on the measured head selected only boot, live-cockpit and
production-boot; no existing probe imports the measurement script.

```sh
npm run probe:select -- --base origin/main --head HEAD
SEELITE_PROBE_RENDERER=hardware INDUSTRY_FRAME_LOG=/tmp/node-1809-final-blocks.jsonl node scripts/measure-industry-frames.mjs > /tmp/node-1809-final-paired.json 2> /tmp/node-1809-final-paired.log
bun scripts/measure-industry.ts > /tmp/node-1809-industry.json 2> /tmp/node-1809-industry.log
bun test tests/refinery-frame-budget.test.ts tests/refinery-catchup.test.ts
npx tsc --noEmit
npm run build
npm run lint:comments
npm run format:check
```

The measurement command writes renderer diagnostics before its final JSON line.
The last line is extracted unchanged as `/tmp/node-1809-comparison.json`.
The `/tmp` paths below identify collection-time files, not durable or public
retention. The round-one follow-up below identifies the durable local copies
and their publication limit.
`/tmp/node-1809-final-blocks.jsonl` contains every valid block, all 11,520
intervals and every strict >16.7/>25 overrun, including indices and matched
authority calls; none is trimmed. The separate profile and diagnostic frame
are `/tmp/node-1809-final-blocks.jsonl.cpuprofile`,
`/tmp/node-1809-final-blocks.jsonl.diagnostic` and
`/tmp/node-1809-final-blocks.jsonl.png`. The diagnostic is excluded from all
reported samples. The observed view has a live pilot, the refinery ahead,
zero off-axis error and 240 rendered frames.

An initial sandboxed Chromium launch failed before sampling. A later docked
control at revision `c23c4c62146d97b5c8caa9777454ca4839db10e4` was invalidated
because the harness required new 3D draws in the intentionally static docked
path. Its complete record remains `/tmp/node-1809-paired-blocks.jsonl`; it is
not an excluded statistical outlier or part of the reported comparison.
The ten-minute shared-GPU gap was observed before each subsequent acquisition.

Fault-injection evidence: `/tmp/node-1809-failing-control.log`. Restored
targeted tests: `/tmp/node-1809-targeted.log` (11 passed). Build, lint and
format logs are `/tmp/node-1809-build.log`, `/tmp/node-1809-lint.log` and
`/tmp/node-1809-format.log`. LFS pull exited 0 with a checkout-skipped warning;
model GLB payloads were already present and model settling succeeded. No git
configuration was changed.

The worktree stays in place for the supervisor's testing and push; no branch was
switched or pushed.

## Independent review

Claude Opus 5.6 reviewed the harness in rounds and then audited the public
transcript excerpts, decision trail, receipt and aggregate evidence. The final
audit supports keeping the scheduler within the measured host and settings. It also reviewed the co-moving pose,
pose restoration, framing and alive-state checks added after its earlier code
review, and found no defect or bias between arms.

The receipt corrections retain the higher docked compound-call peaks, distinguish
a net live-path comparison from isolated production cost, narrow the CPU-profile
scope and identify the earlier test version used for fault injection. Review
artifacts are under `/tmp/node-1809-review/`; the final audit is
`/tmp/node-1809-review/final-review.json`. This was a read-only evidence review;
the reviewer ran no tests. The supervisor's PR and Sage review remain outside
this worker's lane.

## Final gates

All executable checks ran on this host at the clean implementation revision
`09130383b75d9ec5afd72d3d099c1f1655cf2359`, with base
`408d53496a3a84073969b760c7d8330c4c3ff93e`. The final addition is this receipt;
it changes none of the measured or checked executable files.

```sh
npm test && MUTATION_CONCURRENCY=4 npm run test:mutation:changed
npm run probe:select -- --base origin/main --head HEAD
SEELITE_PROBE_RENDERER=hardware npm run probe:smoke -- --base origin/main --head HEAD
```

The full host command ran once and exited 0: 13,303 tests across 782 files,
zero failures, 222 snapshots and 20,408,865 assertions, in 1,147.86 seconds.
The chained changed-line mutation gate exited 0: no changed production files,
zero mutants, survivors or timeouts. The controlled-clock failure control is
covered by the new unit tests; the zero-mutant result is not a mutation-score
claim about production code. Full output: `/tmp/node-1809-full-tests.log`.

Final selection chose exactly `probe-boot.mjs`, `probe-live-cockpit.mjs` and
`probe-production-boot.mjs`. The hardware smoke gate exited 0: **3/3 gating
probes passed in 228 seconds**, peak load 6.6 on 18 cores. It explicitly did not
run 147 of 150 probes. This is selected smoke coverage, not a full-suite pass.
The one visible-window probe ran alone. Selection and gate output are
`/tmp/node-1809-selection-final.log` and `/tmp/node-1809-smoke.log`.

`npx tsc --noEmit`, `npm run build`, `npm run lint:comments`,
`npm run format:check` and `npm run lint` all exited 0. Comment lint, global
format checking and script lint were repeated after the final harness edits;
script lint checked 474 files with no changes needed. The script-lint log is
`/tmp/node-1809-biome-lint.log`. The ancestry check
`git merge-base --is-ancestor origin/main HEAD` also exited 0.

The receipt-only change can be checked for coverage carry with
`npm run probe:select -- --base 09130383b75d9ec5afd72d3d099c1f1655cf2359 --head HEAD`.
No application scheduling, save flushing, simulation rate, graphics quality or
threshold was changed. The existing docked authority cost and uncertain split
of the compound resumption peaks are retained in the receipt for the supervisor;
no graph node was filed or changed by this worker.

## Sage round-one follow-up

The empty-authority-call failure reproduced as `invalid timing samples`. Two
new regression cases failed before the guard: one with two captured intervals
and one with none. Both now preserve the failed block and its failure reasons,
with null summaries where no samples exist. A valid-block case retains the
percentiles, all overruns, finalization and preceding-callback attribution.

Scene preparation and replay sampling are named top-level callbacks. Reporting
uses `summarizeBlock`; fixture generation is a typechecked TypeScript script.
The budget tests share replay injection and facts builders. The extracted
callback bodies have identical tokens after ignoring optional trailing commas;
both generated fixtures are byte-for-byte equal to their prior versions. All
derived fields match across the original 48 valid blocks. Production scheduling
is unchanged.

Original raw blocks, diagnostic/profile, comparison, peak attribution, fault
evidence, review verdict and gates are copied outside temporary storage to
`/Users/fischer/.soma/outputs/seelite-node-1809/review-round-1/baseline/`.
These are durable local copies only: this commit publishes the tables and
rerunnable harness, not those artifacts. A reader of the repository cannot
independently inspect the raw evidence through this commit. `CLAUDE.md` excludes
spike evidence from commits, and this worker may not publish externally; external
artifact publication remains with the supervisor. The measured extra authority
work could exceed slower hardware's available headroom; no slower-host result
or universal pacing guarantee is claimed.

### Refactored harness validation

At implementation revision `9a66d56c76e8e311331e2118637688df2c6bcb3b`, the
required hardware command exited 0 again with 48 valid blocks, six pairs for
each scene/count, 11,520 intervals and all 6,624 strict >16.7 ms overruns
retained. All blocks had exact serialized equality, resumed game time and no
page/shader errors. All flight blocks drew 240 frames; all docked blocks
reused the static 3D frame. This is validation of the refactored harness, not
a replacement quiet-host comparison: one-minute load ranged 2.43–11.46
(p50 4.56), and a process-name/CPU snapshot recorded multiple
other Bun processes. No other tests or model review were started by this
worker during collection. The original lower-load comparison remains the
primary pacing evidence. Slower hardware remains untested.

| Scene | Refineries | Arm | n | p50 ms | p95 ms | Maximum ms | >16.7 | >25 | Resumption p50 ms |
| --- | ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| flight | 1 | control | 1440 | 16.70 | 17.90 | 18.70 | 787 | 0 | 17.10 |
| flight | 1 | replay | 1440 | 16.70 | 18.00 | 18.70 | 727 | 0 | 383.90 |
| flight | 4 | control | 1440 | 16.70 | 18.00 | 18.70 | 720 | 0 | 17.30 |
| flight | 4 | replay | 1440 | 16.70 | 17.90 | 18.70 | 701 | 0 | 1517.20 |
| docked | 1 | control | 1440 | 16.70 | 50.40 | 83.30 | 972 | 395 | 86.40 |
| docked | 1 | replay | 1440 | 16.70 | 50.10 | 83.60 | 967 | 345 | 460.00 |
| docked | 4 | control | 1440 | 16.70 | 50.40 | 84.20 | 929 | 381 | 87.10 |
| docked | 4 | replay | 1440 | 16.70 | 50.10 | 68.40 | 821 | 241 | 1587.00 |

Resumption is authority readiness in flight and a real market quote while
docked. Every replay used the same 23/91 production-bearing calls as before
refactoring. Flight replay authority maxima were 3.40/4.00 ms for
one/four refineries. Docked baseline authority maxima were 83.20/78.60 ms;
replay maxima were 83.50/78.40 ms. These compound-call maxima do not isolate
production from resumed ordinary authority work.

| Scene | Refineries | Extra >16.7, pairs 0–5 | Extra >25, pairs 0–5 |
| --- | ---: | --- | --- |
| flight | 1 | -28, 10, -34, 30, -23, -15 | 0, 0, 0, 0, 0, 0 |
| flight | 4 | -22, -7, -35, 35, 27, -17 | 0, 0, 0, 0, 0, 0 |
| docked | 1 | -12, 7, 0, 6, -18, 12 | -10, -5, -10, -8, -5, -12 |
| docked | 4 | -6, -32, -23, -38, -10, 1 | -24, -24, -23, -22, -22, -25 |

Exact commands, after selection on the implementation revision:

```sh
npm run probe:select -- --base origin/main --head HEAD
SEELITE_PROBE_RENDERER=hardware INDUSTRY_FRAME_LOG=/tmp/node-1809-round1-blocks.jsonl node scripts/measure-industry-frames.mjs > /tmp/node-1809-round1-paired.json 2> /tmp/node-1809-round1-paired.log
bun scripts/measure-industry.ts > /tmp/node-1809-round1-industry.json 2> /tmp/node-1809-round1-industry.log
```

Selection expanded to all 150 probes because the added measurement helper
paths have no declared dependency owner. The required gate is smoke; the full
browser suite was not run. LFS pull exited 0 with the existing checkout-skipped
warning; no git configuration was changed. A launch directed straight into
the Soma archive was rejected by an automatic private-context hook before
execution. Retrying with project-only temporary capture paths ran successfully;
only project measurement artifacts were copied into the local archive afterward.

The rerun files are copied to
`/Users/fischer/.soma/outputs/seelite-node-1809/review-round-1/rerun/`, including
all raw intervals, overruns, profile, diagnostic, image, process snapshot and
industry corpus. SHA-256 identifies the original and rerun raw blocks:

| Local artifact | SHA-256 |
| --- | --- |
| `baseline/final-blocks.jsonl` | `6877350174f152ced0f2b4970f1186b7de16ddecb2700eaf6c6cba28ab4ea40d` |
| `rerun/blocks.jsonl` | `038bc3834e26b66817f4c8e3ca9af455c48f294d7c103ef6ffd905e551d13b7c` |

The public-artifact limitation stated above applies to these copies too.

### Round-one delivery gates

The executable revision is `9a66d56c76e8e311331e2118637688df2c6bcb3b`, with
base `408d53496a3a84073969b760c7d8330c4c3ff93e`. The remaining commit only
updates this receipt. All tests and gates ran on this host.

```sh
npm test > /tmp/node-1809-round1-full-tests.log 2>&1 && MUTATION_CONCURRENCY=4 npm run test:mutation:changed >> /tmp/node-1809-round1-full-tests.log 2>&1
MUTATION_CONCURRENCY=4 npm run test:mutation:changed > /tmp/node-1809-round1-mutation.log 2>&1
npm run probe:select -- --base origin/main --head HEAD > /tmp/node-1809-round1-selection-final.log
SEELITE_PROBE_RENDERER=hardware npm run probe:smoke -- --base origin/main --head HEAD > /tmp/node-1809-round1-smoke.log 2>&1
```

The full unit command ran once and passed: 13,306 tests across 783 files,
zero failures, 222 snapshots and 20,408,895 assertions in 1,245.43 seconds.
Its chained mutation invocation refused the pending receipt edit with exit 2
before running any mutants. That edit was saved outside the checkout and the
receipt restored from the implementation commit. The standalone mutation
retry then exited 0 from the clean checkout: zero changed production files,
mutants, survivors or timeouts. The unit suite was not repeated. This is not
a production mutation-score claim.

The hardware smoke gate exited 0: **3/3 gating probes passed in 229 seconds**,
with peak load 4.7 on 18 cores. It first waited 115 seconds for another
worktree's GPU lock; that wait is outside the reported probe duration. More
than 20 minutes elapsed after the measurement released our previous lock.
Boot passed in 123.8 seconds, production-boot in 28.8 seconds and live-cockpit
in 105.6 seconds. Live-cockpit ran alone. Exactly 147 of 150 probes were not
run: this is selected smoke coverage, not a full-suite pass.

The 14 targeted tests passed, including all three measurement-reporting
regressions and the failing frozen-clock budget control. `npx tsc --noEmit`,
`npm run build`, `npm run lint:comments`, `npm run lint`, `npm run format:check`
and `git merge-base --is-ancestor origin/main HEAD` exited 0. The new
reporting cases had first produced two failures before the empty-sample
guards and passed afterward. No `src/` file changed.

Gate output is copied alongside the archived original evidence under
`/Users/fischer/.soma/outputs/seelite-node-1809/review-round-1/`, with the
`node-1809-round1-` filename prefix. These remain local and unpublished;
this worker has not pushed, opened a PR or changed graph nodes. The worktree
remains for the supervisor's test and push. Receipt-only coverage carry can
be checked with:

```sh
npm run probe:select -- --base 9a66d56c76e8e311331e2118637688df2c6bcb3b --head HEAD
```

## Base merge pass, 2027-01-02

Merged `origin/main` at `e0fefe9cac01851ab17ebfb8b12822741e0a0d1e`
without conflicts, in merge commit
`b4c3b975`. The merge preserves both the node's measurement changes and
main's docked-freight settlement and shipyard-lightmap changes.

The live budget test's extracted Game fixture needed the new real
`settleFreight` method introduced by main. Before that fixture update,
`bun test tests/refinery-frame-budget.test.ts` reported three passes and
one failure: `this.settleFreight is not a function`. Commit
`b55a51ee38b9b7159263a16992ba5cd191a4a9ab` adds the method to the fixture.
No production code changed in this pass.

Commands on this host:

```sh
git merge --no-edit origin/main
bun test tests/refinery-frame-budget.test.ts tests/refinery-catchup.test.ts tests/refinery-frame-measurement.test.ts
npx tsc --noEmit
npm test && MUTATION_CONCURRENCY=4 npm run test:mutation:changed
git lfs pull
bun test tests/shipyard-lightmaps.test.ts --timeout=60000
bun test tests/gantry-truss.test.ts tests/shipyard-lightmaps.test.ts --timeout=60000
bun test tests/shipyard-flight-asset.test.ts tests/station-visuals.test.ts tests/shipyard-lightmaps.test.ts --timeout=60000
git diff --quiet origin/main HEAD -- src scripts/lib/shipped-glb.ts scripts/lib/shipped-shipyards.ts tests/station-proxy.test.ts tests/shipyard-lightmaps.test.ts bunfig.toml
bun test tests/station-proxy.test.ts tests/shipyard-lightmaps.test.ts --timeout=60000
MUTATION_CONCURRENCY=4 npm run test:mutation:changed
git merge-base --is-ancestor origin/main HEAD
git diff --check
```

The 14 targeted refinery tests passed, with 12,086 assertions. Typecheck
exited 0. The full unit suite ran once: 13,321 passes, four failures,
222 snapshots and 20,409,041 assertions across 785 files in 1,439.12 seconds.
It started after the merge; the fixture update was committed while it ran,
before it reached the budget file. All four budget tests passed in the full
run, including the expensive live step's resumed clock and quote guard.

The four failures were all 60-second timeouts in
`tests/shipyard-lightmaps.test.ts`: the three `yard a/b/c: dark, lit, and freed
with its last yard` cases and `the stand-in and the lightmap are never freed
by a yard's own teardown`. They reproduce with base-identical code: the
`git diff --quiet` command above exited 0, and running `station-proxy`
before the lightmap tests gave 67 passes and the same four timeouts in
272.58 seconds. This is a base-equivalent reproduction in this checkout,
not a separate checkout of the base commit. The earlier proxy tests build
authored yards without disposing their meshes, leaving the shared lightmap
loader waiting for a headless renderer before the later tests replace its
load function. The lightmap tests alone passed 4/4; with `gantry-truss`
they passed 8/8; the flight-asset, station-visuals and lightmap combination
passed 73/73. No workaround was applied to the base's lightmap code or tests.
LFS pull exited 0 with the existing checkout-skipped warning; git
configuration was not changed.

The unit failure prevented the chained mutation command from starting.
Its separate invocation on clean revision `b55a51ee` exited 0: zero changed
production files, mutants, survivors or timeouts. The ancestor check and
diff whitespace check exited 0. This is not a production mutation-score
claim. The full unit summary is saved at
`/tmp/node-1809-base-merge-tests-summary.log`; the focused reproductions at
`/tmp/node-1809-base-lightmap-proxy.log` and
`/tmp/node-1809-base-lightmap-order.log`; the mutation output at
`/tmp/node-1809-base-merge-mutation.log`.

This pass only merges the base and repairs its fixture integration. No new
browser gate or performance measurement was run; the earlier receipt's
browser evidence remains tied to its recorded revisions. The next Sage
round reviews the merged branch. The assigned worktree remains for the
supervisor's verification and push.
