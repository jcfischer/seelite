# Changed-line mutation testing

Node #1059 ports crisis-simulator's `scripts/mutation-changed.ts`, not its
whole-module authorization-policy run. Use Node 22 or later and Bun:

```sh
git fetch origin main
npm ci
npm run test:mutation:changed
```

Commit first: the runner requires a clean checkout at the selected head. It
compares `origin/main...HEAD`, passing only added/modified head line ranges to
Stryker. Deleted lines have nothing to mutate. Removing only a trailing comment
does not select the unchanged code. Renames are treated as delete/add, so moved
modules receive the added lines' scrutiny.

`MUTATION_BASE_REF` overrides `origin/main`; `MUTATION_HEAD_REF` overrides `HEAD`
but must identify the checked-out commit. For a historical run, use an isolated
detached snapshot at that PR's merge/head commit and its first parent as base.
No source file is edited or restored by the runner. Stryker instruments its
temporary sandbox and removes it even on failure.

`MUTATION_CONCURRENCY` sets a positive integer worker count (default `1`). CI
uses `4`, one per runner vCPU; each worker runs tests in its own Stryker sandbox. The real CLI
control exercises both surviving and killed mutants with two workers. Tests
that reach resources outside their sandbox may still need a serial local run.

## Shards

A shard owns changed ranges, not files. A file holding more than its share of the
changed lines is cut between ranges and never inside one, because Stryker drops a
mutant that does not fit inside a single range. Each range lands in exactly one
shard. Pieces go largest first to the shard where they cost least, counting the
setup each file adds to a shard as extra lines.

Without `MUTATION_SHARD` the run starts local shards as child processes, each with
`MUTATION_CONCURRENCY` workers: as many as fit the cores at that concurrency, at
most four. `MUTATION_JOBS` overrides the count, and `MUTATION_JOBS=1` runs one
process. Each shard writes to `reports/mutation/changed/shard-<index>/` and
prints its output when it ends; the top directory holds the merged `summary.json`
and `index.html`. A shard that ends without a summary, or red without naming a
failure, is reported as a runner failure.

## Eligibility and test selection

`mutableReason` in `scripts/mutation-changed.ts` owns the include/exclude rule:
tracked `src/**/*.ts`, excluding declarations/tests, reached by a runtime import
from a Bun test within three edges. The runtime dependency closure must contain
no shader module, browser/DOM/canvas/audio API reference, external runtime
package (including Three.js), unresolved import, or nonliteral dynamic import.
The rule deliberately excludes renderer geometry even when Bun tests import it.
Type-only package imports are allowed. This is a conservative static boundary,
not runtime coverage; skipped files and reasons are printed and recorded.

The graph reads imports, re-exports, literal dynamic imports and `require`, not
comments or arbitrary strings. Same-stem reaching tests are preferred; otherwise
the nearest tests are chosen, up to eight files. A test file the change itself
adds or edits joins the same-stem ones when it reaches the source and its time in
`tests/timings.json` is at most 5 s. A file with no recorded time, such as a new
one, always joins, so a slow new test spends the job's budget. No test needs to
import another to be selected. The hand-listed supplements in `testsFor` run on
top of the eight. Tests with matching names that do not import the source are not
selected. `tests/mutation-changed.test.ts`
exercises the boundary and selection.

The command runner uses `coverageAnalysis: "off"`: each mutant runs that file's
selected tests once, with no per-test coverage claim. The quickest test file by
`tests/timings.json` runs alone and the others follow together, and `bun test --bail`
stops a mutant's run at its first failing test. That mutant is killed either way, and a
survivor still runs every selected test. One `bun test --bail` over all the files
saved nothing: it spent the time of the slow files before it stopped. One process per
file made every full pass slower on a CI runner. A survivor can reveal a
gap in the selected tests even if an unselected test would kill it. Inspect it
before calling it a defect. A verified equivalent may be annotated:

```ts
// Stryker disable next-line EqualityOperator: explain why both forms are equivalent here
```

The comment rule permits only a reasoned `disable next-line` line directive
with named mutators. It does not permit an unrestricted `disable all`, an empty
reason, a block directive, or surrounding narration.

## Reports and CI

`reports/mutation/changed/index.html` links per-file HTML reports; JSON reports
and `summary.json` carry locations, replacements, counts, statuses, selected tests,
revisions and wall-clock seconds. Exit 1 means a survivor or a failed/incomplete
Stryker run; exit 2 means setup failed. Zero mutants is reported explicitly and
is not evidence of strong assertions. No score threshold suppresses a survivor.

The `mutation-changed` CI job runs only on pull requests, checks out the actual
PR head with full history and uses Node 22. **It is blocking** (principal's
ruling, 2026-11-28): a survivor, a failed run, or a cancellation turns the PR's
CI red, and no PR merges on a red `mutation-changed`. Ranger's merge gate
already treated it that way. The build/deploy jobs do not depend on it. Reports upload even when mutation
testing fails. A 45-minute job limit bounds cost; cancellation or timeout is an
incomplete measurement, not a clean mutation result, so it blocks too.

Node #1480 bounds the job by that limit. `MUTATION_SHARD` (`index/total`)
deals the changed ranges across six matrix jobs, as [Shards](#shards) describes, and each job uploads
`mutation-changed-<shard>`. `MUTATION_BUDGET_MINUTES` (40 in CI) stops the run
before the job limit: Stryker is killed with its process group, and the file it
was in and every file not started fail by name ("not covered, the mutation
budget ran out"). A run that did not cover every owned file never passes, and
the job ends `failure`, not `cancelled`, so it is a red a worker can act on. Stryker stops a mutant
after 1.5 times the dry run plus 10 s and counts it as detected. Its dry run runs
alone while mutants run `MUTATION_CONCURRENCY` at once, so the script first
times the selected tests alone and then with that many copies at once, and
multiplies the 1.5 by the slowdown (never below 1). Without it, two survivors of
PR #1477 that run 1.10x and 1.21x the dry run alone timed out on a runner at four
workers and counted as detected (node #1480: run 50646574777 before the scaling,
50648834985 after it, figures on PR #1481). A mutant that
disables a search guard, such as `BRANCH_LIMIT` in `src/arcs.ts`, runs until
that limit, so a larger allowance spends the job's budget on those mutants:
with 60 s, PR #1349's 26 timeouts used about 14 of a 22-minute local run, and
CI cancelled the job at its 30-minute limit.

The real CLI control in `scripts/mutation-control.test.ts` creates an
isolated Git fixture. A deliberately weak assertion lets changed predicate
mutants survive and returns 1. Boundary assertions kill them and return 0. It
also checks that unmodified lines were not mutated and that source bytes and Git
status remain unchanged.

Run it with `npm run test:mutation:control`. The Node 22 mutation job runs this
control before testing the PR's changed lines. It is separate from `npm test`
because the ordinary unit shards use Node 20, while Stryker 10 requires Node 22.
The fixture supplies its own Git author/committer identity through its child
environment; it writes no Git configuration.
