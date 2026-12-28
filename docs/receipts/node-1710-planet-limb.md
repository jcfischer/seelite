# Node #1710: the planet-surface limb gate

The limb fixture keeps its original seed, 2.5-radii placement, lighting and five
sample rows. No game source or canonical view changes. The six-pixel geometric
limit, 32-code step limit, visibility floors and resolution checks remain.

## Diagnosis

The complete unchanged GPU probe at `a2c073f4` returned 115/116. At y=178 its
inside-out search stopped at x=296 instead of the geometric limb at x=246,
a radial error of 27.636 pixels. This reproduces the node's reported numbers,
but its attribution to a Courier deck edge was wrong.

At x=293–295 the full RGB values were `[10,11,15]`, `[11,12,16]` and
`[12,13,17]`; the planet-hidden background was `[8,12,21]`, `[9,13,21]` and
`[8,13,21]`. Their summed differences are 9, 8 and 8: the old search's three
consecutive background-like pixels. With the deck meshes hidden the differences
are 8, 8 and 10: still dark,
with the last pixel exactly at the floor. That triple would no longer stop
the old search. The deck therefore changes the contrast slightly, by a mechanism
not identified here; this is not an opaque deck edge. A cabin raycast at that
pixel finds no
intersection whose ancestors are all visible. The captured frame shows dark
planet material there. This identifies the false background detection without
claiming whether the particular material is cloud or ground.

Evidence: `/tmp/node1710-baseline.log`, `/tmp/node1710-attribution.log`,
`/tmp/node1710-attribution-summary.json` and
`/tmp/node1710-attribution-{full,background,withoutDeck,withoutDeckBackground}.png`.
The attribution driver is `/tmp/node1710-attribution.mjs`.

## Correction

`planetLimbEdge` scans from outside for three adjacent pixels at the existing
contrast floor. Interior dark patches cannot terminate that scan. The exact
function is installed in the page and tested headlessly. A displaced or missing
edge stays displaced or missing; the helper receives no expected position.

A separate background hides only the solid surface and uses the full-resolution
arm, matching the full capture. Clouds, atmosphere and deck stay drawn. Its
difference identifies the solid boundary used by the geometric assertion.
The original whole-body-hidden background still owns every existing visibility
reading. The step window starts eight pixels before the outermost of the solid
and atmosphere edges and ends 80 pixels inside the solid edge. This retains the
atmosphere transition as well as the surface transition. A new guard requires
the whole-body outer edge to be found, too. Its diagnostic field is named
`atmosphereEdge`; where no glow is detected, that edge equals the solid limb.

The existing assertion is the browser regression. The new headless regression
was committed first at `b62dd91e`: the original search returns 296 where the
synthetic dark-patch test expects 246. Its 9/7/8 contrast triple is synthetic,
not the captured 9/8/8 row. Its red output is `/tmp/node1710-unit-red.log`; the
corrected helper
and neighboring half-target tests pass in `/tmp/node1710-focused.log`.

The exterior scan intentionally ignores a dark or obstructed patch wholly
inside the limb unless it covers the centre visibility reading. It still rejects
an obstruction that displaces the limb. The five row fractions retain the
Courier framing established by node #1582; no rows below -0.5 radii were added.

## Rejected diagnostics

A 2.3-radii fixture cleared the dark patch but put atmosphere outside the
unchanged geometric tolerance; 2.4 passed its six focused checks but did not
explain the cause. Claude's first audit rejected that attribution gap.
An exterior-only scan with the whole-body background at the original placement
found atmospheric glow 6.031 pixels outside the solid sphere. Moving it to
2.6 radii cleared that check but failed the independent High half-target check.
None of these placement changes ships. The split-background diagnostic passed
6/6 at the original placement; the complete implementation additionally widens
the step window to include the independently detected outer atmosphere.

Diagnostics and their drivers are `/tmp/node1710-{diagnostic-2.3,diagnostic-2.4,exterior-diagnostic,exterior-2.6,surface-background,split-background}.log`
and `/tmp/node1710-{limb-diagnostic,exterior-diagnostic,surface-background,split-background}.mjs`.
The source review is `/tmp/node1710-detector-audit.json`: PASS with no design
blocker, requiring the exact final browser run and comment lint below.

## Acceptance and host gates

The complete probe ran three consecutive times, alone under the machine lock,
on unchanged implementation commit `49498c04`. Each run passed 116/116 with
the deck drawn. Worst solid-limb errors were 0.644, 0.652 and 0.639 pixels;
the unchanged limit is six. Each expanded atmosphere-to-surface step window
reported 10 extra codes, below the unchanged limit of 32.

The lane reported `ANGLE Metal Renderer: Apple M5 Pro`. Complete outputs are
`/tmp/node1710-run-01.log` through `/tmp/node1710-run-03.log`, collected by
`/tmp/node1710-repeat.mjs` in `/tmp/node1710-three-runs.json`. The launcher
refuses quarantined-only selections, so these repetitions used the complete
committed probe directly with `holdProbeLockOrExit` and
`SEELITE_PROBE_RENDERER=hardware`, as node #1591's receipt describes.

A separate external control shrinks only the rendered surface to 95% while
leaving the expected geometry alone. The committed limb assertion rejects all
five rows at 19.45–19.94 pixels of radial error; the other five checks pass.
That diagnostic exits 1 at 5/6, as intended. It is not a complete probe pass.
Its driver and output are `/tmp/node1710-geometry-control.mjs` and
`/tmp/node1710-geometry-control.log`. No control mutation entered the repository.

Commit `e0bc856a` only removes the quarantine entry; the probe and helper are
byte-identical to the three-run implementation at `49498c04`. Selection reports
the planet probe plus boot, live-cockpit and production-boot smoke probes in
`/tmp/node1710-final-code-selection.log`. Only the affected planet probe ran
here; the supervisor owns the final reviewed-head smoke run.

The final independent audit, `/tmp/node1710-final-audit.json`, found no code
blocker and confirmed every existing assertion was retained. Its verdict was
CONCERNS over the receipt's RGB arithmetic and deck-off attribution. Both are
corrected above: the captured triple is 9/8/8, and hiding the deck changes it to
8/8/10 through an unidentified contrast influence. The optional sensitivity and
outer-edge wording qualifications are also recorded here. No further review
round was run solely to review prose.

The probe's quarantine entry is removed. On clean code commit `e0bc856a`,
the required command `npm test && MUTATION_CONCURRENCY=4 npm run test:mutation:changed`
ran once on this host. The unit suite passed 11,839 tests across 712 files,
with zero failures, 221 snapshots and 20,292,620 expectations, in 1,345.98 seconds.
Changed mutation passed with zero eligible files, zero mutants and zero survivors.
This does not claim mutation coverage of the JavaScript helper. Outputs are
`/tmp/node1710-unit.log` and `/tmp/node1710-mutation.log`.

Typecheck, formatting, lint, comment lint, launcher wiring and build passed.
The stale comment suppression was pruned; no allowance grew. Outputs are
`/tmp/node1710-{typecheck,format,lint,comments,wiring,build}.log`.
The branch contains `origin/main` at `a2c073f4`. The final receipt commit
changes prose only over the tested code. This work is probe-only, so it adds
no player changelog entry. The worker's dev server was stopped.

## Handoff

The worker commits only this node branch. The supervisor owns push, posted Sage
on the final head, CI and the final smoke gate; the principal owns merge. No PR
or GitHub comment was created here. The supervisor-provided worktree remains
for its checks and push. No full browser-suite pass is claimed.
