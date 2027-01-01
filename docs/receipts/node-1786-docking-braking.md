# Braking before a late docking refusal

At base `679350df`, the computer can spend the remaining clearance searching
while a ship keeps drifting toward the yard. Zero throttle slows its forward
component but eases lateral drift. A failed search then returns control while
the ship is still moving.

The computer now keeps a clear first curve. If that curve is unsafe at
engagement, it brakes in its held attitude before searching again from rest.
Searching also brakes, and an exhausted search cannot return control until the
ship is stopped. Each translation axis asks for its full opposing authority,
limited to the demand that stops in one step when a full burn would overshoot.
The ordinary attitude assist damps the turn; no turn is commanded during braking.

## The eleven reported refusals

All eleven are **avoidable**, established constructively rather than by a
finite search failing to find a collision: the real Hull step and swept
station collision fly immediate direct braking for 20 seconds of simulation.
Each ship stops below 1 mm/s and meets nothing. The production computer then
docks from each same initial state. There is no unavoidable member of this
set, so its before/after damage is contact damage to zero.

Explorer, 1.4 km from centre, fixed station axis, 0.05 s steps, with the staged
yard ship solid. Directions are the original 120-point golden-angle sphere.
The table uses the current baseline and neutral stick, zero throttle after the
first refusal; it does not repeat the older issue's rounded damage figures.
The supplied temporary reproducer calls `flyComputer` again on later ticks
after a refusal. This harness latches the first refusal and does not call the
computer again, matching the game's disengagement and the stated neutral
continuation. That changes some damage figures while preserving the eleven
named failing starts.

| Yard | Direction | Closing km/s | Avoidability witness | Baseline damage | Now damage | Dock at s |
|---|---:|---:|---|---:|---:|---:|
| Foundry b | 77 | 0.5 | stops clear | 85.93 | 0 | 69.60 |
| Foundry b | 79 | 0.5 | stops clear | 141.23 | 0 | 69.55 |
| Foundry b | 82 | 0.5 | stops clear | 93.71 | 0 | 69.55 |
| Foundry b | 84 | 0.5 | stops clear | 103.10 | 0 | 69.75 |
| Foundry b | 87 | 0.5 | stops clear | 7.66 | 0 | 69.70 |
| Foundry b | 90 | 0.5 | stops clear | 82.90 | 0 | 69.40 |
| Foundry b | 92 | 0.5 | stops clear | 57.12 | 0 | 64.40 |
| Foundry b | 95 | 0.5 | stops clear | 232.88 | 0 | 70.95 |
| Slipway c | 73 | 0.5 | stops clear | 166.19 | 0 | 64.65 |
| Slipway c | 75 | 0.3 | stops clear | 42.05 | 0 | 62.85 |
| Slipway c | 75 | 0.5 | stops clear | 202.01 | 0 | 63.00 |

`tests/computer-braking.test.ts` failed on all eleven before the controller
change (`red.log`), then passed. It holds both the stopping witness and the
computer's dock. The braking-authority rows fly every dockable hull, both
velocity signs, small and large components, at 1/120, 0.05 and 0.1 s steps.
They compare the velocity removed to each axis's physical authority and check
that it never overshoots. An unequal-drive fixture halves the retro vents'
shares and their authority, and holds one-step stopping in both directions.
Separate route rows hold the exact stopped-speed boundary and a fresh engage
after braking. A caged moving ship test holds refusal only after
stopping; `tests/computer-braking-game.test.ts` checks that the game passes the
direct demand, its assist mode and its accelerating frame to the world step.
No new test asserts a wall-clock duration.

## Paired sweep

Every admitted hull (Courier, Interceptor, Freighter, Miner, Patrol, Explorer,
Raider, Tug, Prospector), all three shipyard forms, 120 directions, distances
1.4 and 2.5 km, closing speeds 0.3 and 0.5 km/s: **12,960 paired runs**.
Each flies 0.05 s steps, a fixed station axis, berth seed 1, assembly seed 0,
and the staged yard ship. A refusal is followed by neutral stick and zero
throttle through the rest of the 600-second simulated grant window, without
calling the computer again. Collision ends a run at the first impact.

| Baseline → changed | Runs |
|---|---:|
| dock → dock | 12,843 |
| hit → dock | 107 |
| hit → stopped refusal, no contact | 2 |
| hit → hit | 8 |
| earlier dock lost | 0 |
| new hit | 0 |
| increased damage on an existing contact | 3 |

The two safe refusals are Gantry a, direction 115, 1.4 km, 0.3 km/s, with the
Freighter and Miner. Both are stopped at refusal and stay clear for the rest
of the simulated grant window.

The eight remaining contacts are all at Gantry a, 1.4 km. They are **not
classified as unavoidable by this measurement**: it proves a safe witness for
the eleven named refusals, not impossibility for every other sequence of controls.
Braking removes the maximum speed each translation axis can remove in the
held attitude. Contact damage also depends on the surface and attitude met,
so maximum braking alone does not guarantee lower damage. The stricter
comparison introduced in review fails for the Freighter, Miner and Explorer
at direction 118: those existing contacts do more damage. The earlier
comparison passed its dock and contact-count gates but did not test damage;
it was not evidence that all outcomes were harmless.

| Hull | Direction | Closing km/s | Damage before | Damage now | Contact now s |
|---|---:|---:|---:|---:|---:|
| Freighter | 115 | 0.5 | 103.02 | 69.26 | 0.05 |
| Freighter | 118 | 0.5 | 36.97 | 219.98 | 0.25 |
| Miner | 115 | 0.5 | 101.36 | 48.74 | 0.10 |
| Miner | 118 | 0.5 | 95.79 | 408.73 | 0.20 |
| Explorer | 115 | 0.5 | 101.18 | 40.34 | 0.05 |
| Explorer | 118 | 0.5 | 0.00 | 128.61 | 0.20 |
| Tug | 115 | 0.3 | 31.55 | 31.55 | 0.05 |
| Tug | 115 | 0.5 | 105.41 | 105.41 | 0.05 |

## Reproduction and evidence

Evidence lives outside the repository in `seelite-looks/1786/` beside the
original `seelite-looks/1538/` measurements:

- `before-neutral.jsonl`, `after-final.jsonl`: keyed flight outcomes, times,
  refusal speeds and damage; one row per start, in the same order.
  The final file equals `after-direct.jsonl` byte for byte after expressing
  axial braking as separate main and retro contributions.
- `base-approach-route.ts`, `base-docking-computer.ts`: the base source, with
  imports pointed at this checkout and the base route respectively. Their
  rehearsal, hull physics and collision modules are unchanged by this node.
- `comparison-final-head.log`, `comparison.json`: run-by-run comparison, including
  all residual contacts.
- `red.log`, `direct-braking-test.log`, `focused-third.log`,
  `focused-braking.log`, `route-final.log`: regression and focused verification.

The committed instrument writes either arm and compares complete key sets:

```sh
bun scripts/measure-shipyard-braking.ts /path/after.jsonl
bun scripts/measure-shipyard-braking.ts /path/before.jsonl /path/base-docking-computer.ts
bun scripts/measure-shipyard-braking.ts --compare /path/before.jsonl /path/after.jsonl
```

Comparison exits nonzero for a lost dock, a new hit, increased damage, a
duplicate key or a missing paired run. It reports each damage increase with
its key and both amounts. The saved 12,960-pair comparison now exits 1 for
the three increases above (`review-comparison.json`); no dock is lost and
there is no new contact. These flights cover the reported distances and speeds,
not nearer starts, arbitrary velocities, damaged vents, or every seeded plan.

## Verification

- Deep docking model: all four profiles passed (`docking-model.log`). The
  session and clearance transitions are unchanged; braking retains the
  existing engaged state until a stopped refusal. The final source also
  passed all three unit profiles (`docking-model-final.log`).
- The one full headless run passed 13,228 tests across 774 files
  (`final-tests.log`). After mutation coverage was tightened and the axial
  demand was rewritten algebraically, all 89 focused checks passed
  (`mutation-coverage-tests.log`) and the entire paired sweep was flown again
  with byte-identical results.
- Build, TypeScript, formatting and lint passed (`build.log`,
  `typecheck-final.log`, `format.log`, `lint.log`, `lint-comments.log`).
  The final source passed build, formatting and lint again (`build-final.log`,
  `format-final.log`, `lint-comments-final.log`).
- Final changed-line mutation gate passed: 67 mutants, zero survivors, two
  detected by timeout (`mutation-final.log`, `mutation-summary-final.json`).
  The harness skips Game for its existing browser-runtime rule; the separate
  Game wiring test and hardware probes cover that integration. The harness
  requires a clean committed HEAD, so mutation verification ran after the
  implementation and coverage commits.
- Two focused hardware browser probes passed again on implementation commit
  `88382835`: docking 78/78 checks and docking traffic 4/4, 2/2 probes in
  317 seconds (`probe-docking-final.log`, `probe-runner-final.log`). The
  selector reports all 149 probes because Game method declarations changed
  (`probe-selection-final.log`). This manual filtered run covers docking;
  it is not a full-suite or PR smoke-gate pass.
- The independent comment reviews accepted the removal of two stale blocks
  spanning eight lines, with no restorations or open findings. The comment
  suppression count falls from 3,674 to 3,671.

## Review round 1

Braking now travels on the returned leg and computer command rather than a
mutable route getter. Every engaged flight returns its translation demand
and assist mode, including held run-ins, so the game and headless flier read
the same defaults. The sweep alone adapts historical computer modules that
predate these required fields.

`tests/helpers/shipyard-start.ts` supplies both the eleven regression starts
and the full sweep. The instrument dispatches to separate sweep and comparison
functions. `tests/shipyard-braking-comparison.test.ts` failed first on the
missing damage gate (`review-comparison-red.log`), then passed; it also covers
kept docks, lost docks, new contacts, equal and reduced damage, incomplete
pairings and duplicate keys.

The full replay after the refactor (`after-review.jsonl`, `review-sweep.log`)
is byte-identical to `after-final.jsonl`. Comparing the two implementation
versions passes all 12,960 pairs with no increased damage
(`review-refactor-comparison.json`); comparing against the original baseline
fails only the same three damage increases (`review-comparison.json`).
The 174 focused checks, the final 14 controller checks (including two new
held-run-in rows), TypeScript, build, formatting and both lints passed.
Independent comment reviewer `/root/comment_review` accepted the review-fix
diff, including its new files: one doc block shortened, no restorations,
new suppressions or open correctness or scope findings.
The deep docking model passed all four checks (`review-docking-model.log`),
and all nine comparator regressions passed (`review-comparison-green.log`).

On review implementation `43cc7a58`, the single required host command
`npm test && MUTATION_CONCURRENCY=4 npm run test:mutation:changed` passed:
13,242 tests across 775 files, then 63 mutants with zero survivors and two
detected by timeout (`review-host-summary.log`, `review-mutation-summary.json`).
The mutation harness checks three source files and skips Game under its
existing browser-runtime rule; its docking-law ranges produce no mutants.
The controller, Game wiring tests and hardware probes cover the returned
braking flag and translation fields independently of that mutation coverage.

The focused hardware run passed docking 78/78 and docking traffic 4/4,
2/2 probes (`review-probe-docking.log`, `review-probe-runner.log`). The selector
still expands to all 149 probes (`review-probe-selection-final.log`); the manual
docking filter is focused evidence, not a full-suite or PR smoke-gate pass.

The model's session transitions remain in sync for this review slice:
engage/disengage, clearance, berth ownership and launch state are unchanged.
No model property, event or bound changed. Geometry and translation remain
outside the model and are exercised by the flier, sweep and probes above.
