# Node #1816: probes after live industry activation

The five reported failures reproduce on `0074e828`, which includes the
activation merge `c89dddf4`. The hardware baseline is
`/tmp/node1816-before.log`: 0/5 probes passed, with two crashes, two assertion
failures and one page error.

| Probe | Cause and repair |
| --- | --- |
| capability-outage | The fixture holds the frame clock, advances the world and then reads a console while freight settlement is pending. Settle the real Traffic authority before reading it. |
| dock-arrival | The expected shelf omitted live stock movements and the separate stock-deficit map. Project those inputs, including recovery, in the expectation. Freight catch-up also incremented the console revision unconditionally, rebuilding the Board and losing focus; remove that increment and leave visible market refreshes to the existing console projection. |
| requests | The berth fixture now stubs `traffic.advance`, but this probe still restored `updateTrafficAuthority`. Restore the actual stub before resuming live Traffic. Live freight also changes which voyage the overdue-arrival fixture selects: the former selection is now a mechanical failure, which has no scoopable wreck. Search bounded arrival windows through the live binder for a recoverable loss, then let the game's asynchronous arrival binder select it. |
| raider-consequence | A delayed freight departure rewound the clock on an already advanced world to quote services before the retained capability anchor. Quote the current world, whose stock and service state belong to the settlement clock, while keeping the actual departure timestamp on the load. |
| system-sweep | Live commerce now retains fractional frame time. Two independently booted distress runs inherited different fractions, so exact comparisons of their times failed. Start both searches on the same future period boundary. |

The production changes remove one unconditional revision increment from
`Game.updateTrafficAuthority` and the synthetic historical world clock from
`portsWithReservedDemand` in `src/load-freight.ts`. The other changes repair
probe setup or expected inputs. No assertion is removed and no render window
is shortened.

## Headless evidence

`bun test tests/traffic-console-refresh.test.ts tests/paired-incident-time.test.ts`
failed before the repairs:

```text
paired incident clock: Expected 1650.2229, Received 1650.191
console revision: Expected 7, Received 8
0 pass, 2 fail
```

The regression tests were committed before their repairs in `c8dc7dea`. The
same command then passed both tests. The related freight, capability-time,
station-console, holdings and freighter-incident checks also passed.

`bun test tests/freight-causal-clock.test.ts` also failed before its repair:

```text
capability-time: invalid identity, budget, counts or retained interval
projectRetainedCapability -> capabilityAvailability -> stationServices
-> freightStockNow -> portsWithReservedDemand -> dispatchFreight
0 pass, 1 fail
```

The voyage departed at `142.2672187210992`; a raider mutation advanced the
retained capability anchor to `143.2672187210992`. The test was committed in
`8d73eb7b` before the repair. It now verifies the retained launch identity and
world clock, exact stock debits, an idempotent replay and a loadable save.

The independent diff and comment review found one readiness race in the new
clock-settlement helper: the final Traffic update can create another pending
load. The helper now requires both a successful update and no pending freight;
the reviewer's reproduction returned `calls:2,pending:false` after that repair.

The request fixture's original live selection was a mechanical failure carrying
Furs. A headless replay of the revised search finds an accident at
`1358.6645968310636`, whose scheduled arrival was `1357.6581710294063`.
Production identification and scoop functions leave its cargo and recorder
held, and the requester offers `recording-copy`. No item or cause is forced.
The browser assertion still requires an already overdue loss and now also
rejects the mechanical-failure cause explicitly.

## Final verification

The final repair tree passed all five required hardware probes, sequentially
under one GPU lock. `/tmp/node1816-final-probes.log` reports
`5/5 gating probes passed`. The command was:

```sh
PROBE_CONCURRENCY=1 PROBE_SELECTION=1 \
PROBE_FILES=probe-capability-outage.mjs,probe-dock-arrival.mjs,probe-raider-consequence.mjs,probe-requests.mjs,probe-system-sweep.mjs \
npm run probe:gpu -- --log /tmp/node1816-final-probes.log
```

This is selected coverage: 145 of 150 browser probes were not run. The full
selector reports broad impact through shared helpers; no full browser suite
was run by this worker.

The full host run passed: `13282 pass`, `0 fail`, 222 snapshots, across 780
files. Output is `/tmp/node1816-tests.log`. Typecheck, `format:check`, `lint`,
`lint:comments` and build also passed; build output is
`/tmp/node1816-build.log`.

The mutation checker requires a clean committed checkout, so its initial
invocation stopped before running mutants. It then passed on repair commit
`aa7778fa`: one changed-line mutant killed, zero survivors, zero timeouts.
Output is `/tmp/node1816-mutation-final.log`, with the generated report at
`reports/mutation/changed/index.html`. The final receipt-only commit records
that result without changing application, probe or test code.
Sage review and CI belong to the supervisor's subsequent PR lane.
