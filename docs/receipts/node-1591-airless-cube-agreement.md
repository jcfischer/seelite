# Airless cube agreement with the Courier deck (node #1591)

The failure is in the comparison's sampling geometry. Each arm independently
thresholded the difference between the planet shown and hidden, bounded that
mask, and divided its own bounds into six columns and six rows. The two programs
can cross the eight-code mask threshold at different limb pixels. Their patch
indices then cover different canvas coordinates, including different amounts of
the Courier deck's sharp dark edges. Downsampling the composed frame to 300 by
300 does not remove that distinction.

The support detector and frame reader remain in `__discBox` and
`__framePixels` in `scripts/probe-planet-surfaces.mjs`. The original independent
grid walker was in `__bodySignature`; after review round 1 that wrapper delegates
to `scripts/lib/paired-body-signatures.mjs`, as does the cube comparison.

The deck reaches this measurement through the composed image and its visible
occlusion of the planet. The bake renders a separate quad scene; changing the
deck's shadow casting is unnecessary. This change touches no game renderer,
deck mesh, shadow, exposure, bloom or occlusion setting.
The cabin enters the composite at `src/main.ts:4893`; the bake's separate scene
and draw are at `src/planet-bake.ts:350` and `src/planet-bake.ts:410`.

## Evidence

Measurements used the hardware lane, ANGLE Metal on an Apple M5 Pro, with a
900 by 900 viewport. Diagnostic captures retained both raw images and masks
in the page and recomputed the patch means from those same captures.

| Reading | Baked left bound | Four-tap left bound | Worst patch / disc mean |
| --- | ---: | ---: | ---: |
| Original baseline | independently derived | independently derived | 15.2% |
| Diagnostic green mode | 44 | 41 | 10.5% |
| Eight locked diagnostic pairs, original sampling | 44 | 40 | 15.1–15.2% |
| The same eight captured pairs, shared grid and pixels | 44 | 40 | 5.68–5.73% |

The locked diagnostic held the baked grid fixed when recomputing both arms.
The shipped helper instead uses the union of their bounds, so neither arm owns
the comparison grid. It intersects their visibility masks and averages exactly
the same pixels for both programs. Both captures execute in one page task, so
the simulation cannot advance between them. The material pin is still read back;
both deck-drawn states are checked. The 12% band, eight comparable patches and
eight samples per populated patch remain in force.
The paired sampler applies to every bakeable class in this comparison, not only
to airless.

The first complete repaired probe measured 5.4%, with 34 comparable patches and
`deck drawn true/true`. A deliberately incorrect cube, baked with `seedOffset`
increased by 17 and then compared with the original procedural seed, measured
23.0% on 34 patches with the deck drawn in both arms. The unchanged band rejects
this seed-shift mismatch. The negative-control diagnostic passed 36/36 checks;
it ends after the cube-agreement section and is not a complete probe run.

The focused sharp-edge regression also distinguishes the old sampler: identical
spatial colours report 98 versus 120 after their mask bounds differ. The shared
sampler reports 120 in both arms. Separate cases retain different surface colours
and refuse patches with insufficient shared support.

Evidence remains outside the repository:

- `/tmp/node1591-baseline.log`
- `/tmp/node1591-diagnose.log`
- `/tmp/node1591-diagnose-locked.log`
- `/tmp/node1591-corrupt-control.log`
- `/tmp/node1591-legacy-test.log`
- `/tmp/node1591-focused-tests.log`
- `/tmp/node1591-fixed-first-launcher.log`

## Independent baseline failure

The complete original probe on untouched base `116be4f7` passes 114/116 checks
on this host. Besides the airless row, its half-resolution limb fixture selects
a deck edge at y=178:
expected x=246, found x=296, 27.6 pixels from the geometric limb. The repaired
probe passes 115/116 and retains that same independent failure. The limb
assertion and the existing quarantine are unchanged. A target-row pass is not
a claim that the complete probe is green.

The launcher refuses a quarantined-only selection before opening a browser.
After the first repaired launcher run, the acceptance repetitions therefore run
the complete committed probe script directly, with its hardware lane and the
same machine lock. With this checkout's dev server on port 5183, the equivalent
single-run command is:

```sh
SEELITE_PROBE_RENDERER=hardware PROBE_ORIGIN=http://127.0.0.1:5183 \
  node --input-type=module <<'JS'
import { holdProbeLockOrExit } from "./scripts/lib/probe-lock.mjs";
await holdProbeLockOrExit("node1591 planet-surfaces acceptance");
await import("./scripts/probe-planet-surfaces.mjs");
JS
```

## First implementation: ten consecutive complete runs

All ten ran alone under the machine lock on code commit `a8f953ce`, without
changing the implementation between runs. Each target row had 34 comparable
patches, `deck drawn true/true`, and the unchanged 12% band. Each complete probe
finished at 115/116 checks, with only the independent baseline limb failure.

| Run | Worst patch / disc mean |
| --- | ---: |
| 1 | 5.1% |
| 2 | 5.1% |
| 3 | 5.4% |
| 4 | 5.5% |
| 5 | 5.4% |
| 6 | 5.2% |
| 7 | 5.4% |
| 8 | 5.1% |
| 9 | 5.4% |
| 10 | 5.4% |

The complete logs are `/tmp/node1591-run-01.log` through
`/tmp/node1591-run-10.log`; their per-run head, verdict, deck state, complete
check count and retained baseline failure are in `/tmp/node1591-ten-runs.jsonl`.
Receipt commit `b0f3874c` changed prose only over the tested `a8f953ce`
implementation. The review-round implementation and its measurements follow below.

## First implementation: local verification and handoff

- Focused sampling and probe-selection tests: 93 passed, zero failed.
- `npx tsc --noEmit`, `npm run format:check`, `npm run lint`,
  `npm run lint:comments`, launcher wiring and `npm run build`: passed.
- `npm test`: 11,184 passed, zero failed, across 682 files. It ran once.
- `MUTATION_CONCURRENCY=4 npm run test:mutation:changed`: passed, with zero
  eligible files and zero mutants. This does not claim mutation coverage of the
  new JavaScript helper.
- The branch contains `origin/main` (`116be4f7`).

The combined test command initially reached the mutation launcher with this
receipt still untracked. Its clean-checkout precondition refused the run. The
receipt was moved outside the checkout, only the mutation step was retried on
clean `a8f953ce`, and the receipt was restored. The unit suite was not repeated.
The logs are `/tmp/node1591-unit.log`, `/tmp/node1591-mutation-preflight.log`,
`/tmp/node1591-mutation.log` and `/tmp/node1591-build.log`.

Independent comment and code review found no sampling blocker and approved the
changed comments. Its quarantine recommendation was taken. Posted Sage review,
CI, the supervisor's browser gate and the principal's merge remain delivery
gates; this worker opens no PR and pushes nothing. The worktree remains for the
supervisor's checks and push.

## Audit disclosures

Claude Opus 5.6 approved the implementation with no correctness blocker. Its
review is `/tmp/node1591-claude-review.json`; the decision trail and transcript
audit are `/tmp/node1591-decisions.tsv` and `/tmp/node1591-audit.md`.

The quarantine's existing reason still describes the repaired airless failure.
It is now stale. Before this node is closed, the supervisor needs to give the
independent limb failure a follow-up owner and update that quarantine reason.
Until the quarantine can be lifted, the repaired row does not gate the ordinary
suite. This worker leaves the entry unchanged for that follow-up.

`npm run probe:select -- --base origin/main --head HEAD` selected all 143 probes
because the dependency registration touches `probe-contract-roots.mjs`. Its
selection output is `/tmp/node1591-selection.log`. Those 143 probes were not run here: the worker
contract permits only affected probes. The full selector is also distinct from
the PR smoke gate described in `CLAUDE.md`; the supervisor owns its final
browser run. No full-suite browser pass is claimed.

The source comments' older correct/corrupted-bake figures describe prior
calibration and are not current calibration for this deck scene. The measured
5.1–5.5% correct reading and 23.0% corrupted reading put the unchanged 12% band
roughly twofold from either side, not an order of magnitude. The new control
covers one class, distance and seed shift. At that stage, old-versus-new
sensitivity on the same corruption and a direct flipped-face control had not
been measured. Review round 1 adds the flipped-face
control below.

The 10.5% green-mode diagnosis came from an earlier diagnostic without a
recorded lock; one later direct repetition overlapped another job. The eight
locked diagnostic pairs all showed the 44/40 red mode. The upstream reason that
the thresholded edge changes by one pixel remains unidentified; the evidence
does show how independently placing the grids amplifies that change.

The first implementation excluded pixels detected in only one arm without a
separate loss bound; review round 1 below adds that bound. In the green
diagnostic, 25,179 pixels were shared out of 25,218 and 25,206 detected pixels. The minimum sample and patch counts remain, but
neither this example nor the seed-shift control proves rejection of every
possible bake defect. The prior comment-review artifact is the worker's summary;
the Claude audit is the separately retained independent verdict.
Claude checked the ten-run summary, but did not inspect the ten complete run
logs; those remain available at the paths above.

## Review round 1

Sage's three code findings are addressed. The pin-refusal error again names
the requested radii. All three existing callers of `__bodySignature` remain,
and that wrapper now calls `pairedBodySignatures(box, box, grid)[0]` rather
than carrying a second grid walker. New self-pair tests use 119-by-119 support
with grids 5 and 6: every detected pixel is retained, every patch is unchanged
and excluded support is zero. The flagged selection-output sentence now names
that output directly, avoiding ambiguity with the canonical gameplay term Events.

The visibility check is independent of the colour patches. Each signature now
reports `supportLoss = (detectedPixels - sharedPixels) / detectedPixels`.
The comparison requires no more than 1% in either arm, in addition to the
unchanged 12% colour band, eight comparable patches, eight samples per populated
patch, pin read-back and drawn-deck checks. A missing body reports total loss.
The diagnostic explicitly labels each number as pixels absent from the peer:
when the baked draw has a hole, the four-tap capture owns the excluded pixels.

Default: the excluded-support limit is 1%, because the initial airless reading
was approximately 0.15% and a missing region must have a separate bound. This
is a probe calibration, not a promise to detect every smaller defect. Dark
fragments that still differ from the background remain in the colour comparison.
The live visibility control measures roughly 9.8% loss; defects just above
the 1% boundary were not separately calibrated in the browser. There is no
claim of universal bake-defect detection.

Before the change, a synthetic 6.25% interior hole left 35 identical patches
and no loss metric. The new metric reports exactly 6.25%; a separate missing-face
fixture reports 50%. A small threshold fringe reports 0.167% with equal colours.
All eight sampler tests pass. The initial complete hardware run passed every
bake comparison, with detected support excluded by the shared mask from 0.01%
to 0.57%, and retained the known independent limb failure (115/116 checks).

The external shader controls keep the Courier deck drawn. The first centered
screen-space hole did not intersect the drawn surface and was correctly not
rejected; it is not evidence for visibility sensitivity. The successful hole
control discards tiled 24-by-24 squares every 80 fragment pixels. The flipped-face
control rotates the two tangential sampling coordinates of each cube face by
180 degrees while keeping its dominant component. No game source changed.

A first diagnostic with a separate reporting predicate passed 37/37 checks.
The independent Claude audit requested that the corruptions also go through the
committed assertion. The retained controls therefore inject only the shader
defect before the normal comparison, run its unchanged `check(...)`, and end
after the cube-comparison section. Their expected target-row failures are
recorded below; these are partial diagnostics, not complete probe passes.

| Committed assertion control | Comparable patches | Colour difference | Baked/four-tap support excluded | Outcome |
| --- | ---: | ---: | ---: | --- |
| Tiled holes in the baked draw | 34 | 5.3% | 0.18% / 9.76% | Target assertion fails on support |
| Cube faces rotated in-plane | 34 | 266.9% | 1.58% / 5.14% | Target assertion fails |

Each partial control finished with 34/35 checks and exactly the expected
target assertion failure. The control driver verifies that no other assertion
fails. Both deck checks remained true. Their source and evidence are
`/tmp/node1591-round1-committed-controls.mjs`,
`/tmp/node1591-round1-run-controls.mjs`,
`/tmp/node1591-round1-committed-hole.log`,
`/tmp/node1591-round1-committed-flipped-faces.log` and
`/tmp/node1591-round1-committed-controls-summary.log`.

The independent audit is `/tmp/node1591-round1-independent-review.json`.
It confirmed the separate visibility bound, sampler delegation and retained
12% band, and requested the self-pair tests, clearer loss labels and committed
assertion controls above. It also required the ten stability repetitions below.

## Reviewed implementation: ten consecutive alone runs

All ten complete scripts ran sequentially on code commit `f1f2b77a`.
Every target row had 34 comparable patches and the Courier deck drawn in both
captures. All 80 bake-comparison rows passed. Excluded support across all
classes and both distances ranged from 0.01% to 0.64%, below the 1% limit.

| Run | Airless colour difference | Baked/four-tap support excluded | Complete probe checks |
| --- | ---: | ---: | ---: |
| 1 | 5.4% | 0.15% / 0.10% | 115/116 |
| 2 | 5.5% | 0.16% / 0.10% | 115/116 |
| 3 | 5.4% | 0.17% / 0.10% | 115/116 |
| 4 | 5.5% | 0.16% / 0.10% | 115/116 |
| 5 | 5.5% | 0.15% / 0.10% | 115/116 |
| 6 | 5.4% | 0.17% / 0.10% | 115/116 |
| 7 | 5.4% | 0.16% / 0.10% | 114/116 |
| 8 | 5.5% | 0.16% / 0.10% | 115/116 |
| 9 | 5.4% | 0.15% / 0.11% | 115/116 |
| 10 | 5.4% | 0.15% / 0.11% | 115/116 |

Every run retains the known independent limb failure. Run 7 also failed the
unchanged jovian three-second repeatability check: coefficient difference 0.058
against its 0.05 ceiling. This is not a complete-probe pass. The collector stopped
on that additional failure; after inspection, a second collector ran only the
remaining runs 8–10 on the same head, retaining every assertion and recording
both failure types. No target-row failure occurred between the ten samples.

The machine lock held run 8 for 589 seconds behind another checkout's probe
run. That wait occurred before browser launch; the measured runs did not
overlap. The original collector, continuation, complete outputs and summary are
`/tmp/node1591-round1-repeat.mjs`,
`/tmp/node1591-round1-repeat-remaining.mjs`,
`/tmp/node1591-round1-run-01.log` through
`/tmp/node1591-round1-run-10.log`,
`/tmp/node1591-round1-ten-runs.jsonl` and
`/tmp/node1591-round1-aggregate.json`.

The additional band-repeat failure reproduces with the original probe source
from `origin/main` (`116be4f7`) against this checkout's identical game code.
A bounded diagnostic repeats its unchanged three-second fixture 32 times,
resetting the same lit view before each pair. One pair fails at 0.059 against
0.05, matching the PR run's 0.058. The partial diagnostic ends at 111/112
checks; it is not a complete base-probe run. The entire jovian-band section is
byte-identical between base and head, and `src/`, `band-tones.mjs`,
`view-placement.mjs` and `probe-guard.mjs` have no changes. The failure is
retained, with no assertion or ceiling changed and no claim of complete-probe
green. Evidence: `/tmp/node1591-round1-baseline-band.mjs`,
`/tmp/node1591-round1-baseline-band.log` and
`/tmp/node1591-round1-band-source-identity.txt`.

## Final independent audit and evidence checks

The final Claude audit, `/tmp/node1591-round1-final-audit.json`, found no
concrete correctness blocker and closed the prior committed-predicate, stability,
labelling, return-shape and self-pair-test gaps. It reviewed the supplied source
excerpts, summaries and control failures, not every complete run output. Posted
Sage review on the final head remains the supervisor's next gate.

Optional integer-edge hardening was left out: an exhaustive check of all 45,150
possible integer axis bounds in a 300-pixel capture, separately for grids 5 and
6, found no missing terminal pixels with the current expression. This is a
finite-domain result for this probe, not a claim about arbitrary dimensions or
grids. The output is `/tmp/node1591-round1-edge-audit.json`.
The independent audit's summary-verification gap is made reviewable by
`/tmp/node1591-round1-aggregate.mjs` and its output
`/tmp/node1591-round1-aggregate-validation.json`; it reads all ten complete
outputs and checks all 80 rows, their 34 patches and both drawn-deck readings.
The source literal is confirmed as `SUPPORT_LOSS = 0.01`, not inferred from
the rounded percentage in the diagnostic.

## Final host verification and handoff

On clean code commit `f1f2b77a`, the complete required command
`npm test && MUTATION_CONCURRENCY=4 npm run test:mutation:changed` ran once.
The unit suite passed 11,189 tests across 682 files, with zero failures and
222 snapshots, in 1,053.68 seconds. The changed-mutation step passed with zero
eligible files, zero mutants and zero survivors. That is not mutation coverage
of the JavaScript sampler. Outputs are `/tmp/node1591-round1-unit.log` and
`/tmp/node1591-round1-mutation.log`.

Typecheck, format, lint, comment lint, launcher wiring and build passed. Their
outputs are `/tmp/node1591-round1-static.log` and
`/tmp/node1591-round1-build.log`. The branch contains `origin/main`
(`116be4f7`). The final commit changes only this receipt; the executable code
is the head used for the ten acceptance repetitions and the full host command.

Selection at `f1f2b77a` still reports all 143 probes because of the original
contract-root registration; its output is
`/tmp/node1591-round1-final-selection.log`. This worker ran only the affected
planet-surface probe and its controls, as instructed. No full-suite browser
pass is claimed. The supervisor owns posted Sage review on the final head,
CI, the final browser gate and push; the principal owns merge. The existing
quarantine and independent limb and band-repeat failures remain disclosed.
