# Airless cube agreement with the Courier deck (node #1591)

The failure is in the comparison's sampling geometry. Each arm independently
thresholded the difference between the planet shown and hidden, bounded that
mask, and divided its own bounds into six columns and six rows. The two programs
can cross the eight-code mask threshold at different limb pixels. Their patch
indices then cover different canvas coordinates, including different amounts of
the Courier deck's sharp dark edges. Downsampling the composed frame to 300 by
300 does not remove that distinction.

The original sampling steps remain visible in
`scripts/probe-planet-surfaces.mjs:290` (`__discBox`),
`scripts/probe-planet-surfaces.mjs:353` (`__bodySignature`) and
`scripts/probe-planet-surfaces.mjs:524` (`__framePixels`).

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
that real mismatch. The negative-control diagnostic passed 36/36 checks; it ends
after the cube-agreement section and is not a complete probe run.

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

## Ten consecutive complete runs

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
The final receipt commit changes prose only; its runtime code is the tested
`a8f953ce` implementation.

## Local verification and handoff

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
because the dependency registration touches `probe-contract-roots.mjs`. Its log
is `/tmp/node1591-selection.log`. Those 143 probes were not run here: the worker
contract permits only affected probes. The full selector is also distinct from
the PR smoke gate described in `CLAUDE.md`; the supervisor owns its final
browser run. No full-suite browser pass is claimed.

The source comments' older correct/corrupted-bake figures describe prior
calibration and are not current calibration for this deck scene. The measured
5.1–5.5% correct reading and 23.0% corrupted reading put the unchanged 12% band
roughly twofold from either side, not an order of magnitude. The new control
covers one class, distance and seed shift. Old-versus-new sensitivity on that
same corruption and a direct flipped-face control were not measured.

The 10.5% green-mode diagnosis came from an earlier diagnostic without a
recorded lock; one later direct repetition overlapped another job. The eight
locked diagnostic pairs all showed the 44/40 red mode. The upstream reason that
the thresholded edge changes by one pixel remains unidentified; the evidence
does show how independently placing the grids amplifies that change.

Shared support excludes pixels detected in only one arm, without a separate
loss bound. In the green diagnostic, 25,179 pixels were shared out of 25,218
and 25,206 detected pixels. The minimum sample and patch counts remain, but
neither this example nor the seed-shift control proves rejection of every
possible bake defect. The prior comment-review artifact is the worker's summary;
the Claude audit is the separately retained independent verdict.
Claude checked the ten-run summary, but did not inspect the ten complete run
logs; those remain available at the paths above.
