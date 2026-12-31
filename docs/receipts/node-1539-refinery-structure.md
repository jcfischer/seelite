# Warren, Collar, Spar and Works supports: node #1539

## Current result

The production refinery builder adds the approved Warren hopper crossing, Collar radial stays, Spar service spine and Works pipe rack from `88eb0b3746a5ab7ea16380cebdecc6f8c0aeef9e`. The historical `.worktrees/seelite-1536` directory is absent on this machine. The exact study is available in `/Users/fischer/work/cyphr/spark/seelite`; the integration reads that repository's commit without changing its checkout.

`bun scripts/check-refinery-study.ts /Users/fischer/work/cyphr/spark/seelite` verifies the original design source SHA-256, evaluates the approved generator and compares every endpoint, width, finish and pipe flag with production after rounding coordinates to nanometres. The regression tests pin independently derived hashes at micrometre rounding. All 1,146 members match. The checker and its recorded output make provenance repeatable without retaining another worktree.

| Form | Structure | Members / new collision boxes | Added triangles | Material batches |
| --- | --- | ---: | ---: | ---: |
| Warren | Hopper crossing and upper terrace returns | 141 | 1,692 | 4 |
| Collar | Radial stays on both sides of the belt | 700 | 8,400 | 4 |
| Spar | Longitudinal service frames and aft returns | 194 | 2,328 | 4 |
| Works | Braced rack, nine pipe runs and crossbars | 111 | 1,656 | 4 |

Both quality presets retain the same approved geometry. There is no new asset download or LOD/loading policy. Existing rock geometry, materials, refinery fixtures, belt lighting and the star-centric lighting path are retained; no planetshine is added. New steel uses the existing refinery finish binding. The separately named new service ochre material retains the existing ochre treatment. The checkpoint `cp-seelite-structure-belt`, the principal's production look verdict and supervisor review remain pending. This worker does not provide the visual acceptance verdict.

## Geometry, materials and collision

The study uses the shipped refinery's station frame directly, in metres; the existing builder scales that exterior to kilometres. Loader-backed tests transform each actual installed vertex through the production hierarchy and verify it against the corresponding station-frame proxy within 1 mm. No additional study-to-flight translation is applied. Both creation paths keep a non-turning refinery. The station proxy stores its refinery solids in the field named `spinning`; its frame has zero rotation. The named passages test the union of both proxy fields and explicitly require a populated full refinery proxy.

The same pure member pose supplies rendering and collision. Each square beam has one matching oriented box; all rendered corners are covered, and projected extents match within 1 mm. Convexity therefore covers the complete rendered beam surfaces. Each 12-sided Works pipe is enclosed by one box; its maximum extra radial space is below 2.7 m, inside the existing 10 m plant empty-space limit. Existing rock proxies retain their 20 m tolerance. No solver, separation distance, contact tolerance, advancement target, iteration limit or existing packed proxy changes. All four refineries retain their existing 0.8 m thinnest extent; the narrowest new member is 2.99 m. The fitter removes the analytic group before refitting the unchanged GLB so the additions cannot be fitted twice.

Attachment checks read the shipped triangle surfaces before adding supports. They seed members whose ends reach a surface within the member half-width, then traverse intersecting oriented member boxes. Every form has a connected attachment path and no floating component; Collar includes all 700 members. These checks allow the intended seated ends and intersections with existing plant or rock. They do not claim that an approved support never enters its mounting surface. The matched Collar close view and flyby provide the visual intersection evidence.

Every one of the 1,146 new members is hit by a 200 m sweep at `MAX_DT`, with an impact during the tick and no ghost. Tests bound forward member boxes outside the authoritative pad approach cylinder. Spar's aft return is behind that cylinder; extending the assertion infinitely aft would reject valid existing station space. The existing all-form collision corpus checks aperture clearance, approach, launch, shallow restore and cruise against the complete station proxy.

Usable gaps have continuous 16 m radius tube checks against every refinery solid. Each segment is divided into intervals no longer than 1 m, and the queried radius includes half an interval, so the sample spheres cover the entire tube. A synthetic obstruction between samples and off the centreline makes the check fail. These are clear static routes, not a general manoeuvring claim:

- Warren: `(−80, 400, −50)` to `(−80, 400, 180)`, below the hopper crossing and between its uprights.
- Collar: four radial routes from radius 560 m to 850 m at y = ±150 m, angles `9 × 2π/22` and `11 × 2π/22`, centred about z = −230 m. The start lies inside every stay chord radius at that height, including a member-width margin, and the end lies beyond every chord radius. Injecting a box into each route makes the continuous check fail.
- Spar: x = ±350 m to ±410 m at y = 0, z = −190 m, through both spine interruptions.
- Works: `(−30, 290, −110)` to `(−30, 290, 10)`, beneath the pipe rack.

The first gap fixture incorrectly queried the empty `static` field; its apparent pass was discarded. Several guessed longer routes then met existing rock or plant. The final tests use the explicit clear routes above without changing geometry or tolerances. The populated-list assertion and synthetic obstruction retain regressions for that evidence error. The production courier hull also sweeps every named route at `MAX_DT`, with no impact, ghost or endpoint deviation.

Materials are batched by the four approved finishes, following Gantry's integration approach. Box faces use actual dimensions at the study's 22 m tile scale. Pipes use circumference on the sides and planar dimensions on the caps. Tests check square edge lengths against UV distances, pipe circumference and axial scale, and cap ranges. The headless GLB decoder omits image references; a direct shipping-GLB metadata preflight confirms that all four reused finishes use one repeating base-colour sampler, with no texture transform or additional texture slots. Actual image loading remains in the production browser evidence. New materials have no invented lightmap coordinates. Repeated builder calls install one group; existing shared geometry/material ownership handles cloning and teardown.

## Asset and runtime preflight

The four existing GLBs are unchanged. No Blender export, recompression, quantization or proxy regeneration is required. The actual shipping models decode through the production loader in the tests. `npm run build` passes its existing 25 MiB per-file deployment guard.

| GLB | Bytes | SHA-256 |
| --- | ---: | --- |
| warren | 3,608,380 | `dc8abb68994d705a37624817dfdb438141f8b7682004f82a0288860146c9437a` |
| collar | 3,170,960 | `378984893d476b890e1942df784645fb99239611ea921e1b20030310faf9483f` |
| spar | 4,977,516 | `5a50460f3757ba69b6bea3f7da9029e4bfc386a86c1c60555134451f8dfa35f2` |
| works | 4,709,692 | `8fbc7d41bf62d21fe9e6e8a6b98626a8c74d2328e19a5e8366c61d3d75a7c9e1` |


The addition uses the existing builder before template sharing and model installation. Boot, background loading, retry and procedural stand-ins keep their existing paths. The simulator retains authored collision while a stand-in is drawn. Rebuild/dispose and duplicate-install checks exercise the new shared geometry. There are no new moving parts, loader callbacks, network requests or independent lighting resources. Cold download/install stall and distance-transition optimization are not separately measured here; the new group follows its original exterior's visibility policy.

## Focused evidence method

Run `SEELITE_PROBE_RENDERER=hardware node scripts/measure-refinery-structure.mjs`. This builds the production bundle, validates tree identity, holds the machine GPU lock and verifies a hardware renderer. It uses seed 42, systems 0 (Warren), 3 (Collar), 11 (Spar) and 8 (Works), at 1440 × 900 and device scale 1, on both quality presets. Each fixture waits for the full model catalogue and installed meshes, removes traffic presentation, holds the clock and compares visible/hidden structure arms in the same scene. Only two focused framings are used: structure and docking axis. No full view set or full probe suite runs.

Each arm has five shuffled blocks of 60 renders, fenced before and after by a 1 × 1 readback. The report records whole-render wall time, submission time, actual submitted triangles and draw calls, WebGL status, shader tally, page errors, renderer, machine load and built script hashes. The incremental timing verdict is **inconclusive as a bounded performance regression or speedup claim**: this run does not profile the hardware limiter or establish its physical throughput ceiling. Both arms use the same production flags, renderer, viewport and lighting; shuffled repeats reduce drift. The measured work and errors are independently checked. Timing ranges are retained rather than converted into a claimed frame budget guarantee.

Matched 12-second flybys move and roll the camera through a held world. They demonstrate the rendered structure and docking sightlines in motion, not flight physics. Their recorded cadence includes screencast and encoding overhead; physical clearance rests on the collision tests. The target panel can retain the boot target while the held-world camera shows another station; the fixture asserts the refinery identity independently. These recordings do not evidence target selection, a live grant or a flown docking manoeuvre.

The first hardware attempt, on `bea4e575`, stopped before any fixture or capture because the adapted instrument selected the nonexistent type `shiprefinery`. Its report remains `passed: false` in `failed-first-run.json`. The correction adds regressions against the station type registry and all four generated fixture forms. A TypeScript matcher correction follows it. The successful retry starts after the required ten-minute lock gap.

The worker attributes the successful run to application/test head `31e60cf35789cfe92e7fee225a7b3c42b6c61cac`, from its execution record and unchanged checkout. The original report stores bundle hashes rather than a commit field; those hashes were independently rechecked against the retained production bundle and match (`measurement-provenance.json`). The run was from 2026-12-31T07:58:17.383Z to 2026-12-31T08:06:29.977Z, on an Apple M5 Pro with 18 cores. Renderer: `ANGLE (Apple, ANGLE Metal Renderer: Apple M5 Pro, Unspecified Version)`. Load averages were 17.582 / 16.259 / 13.531 at start and 7.690 / 8.686 / 10.560 at end. The worker's unit/mutation jobs had finished, but the elevated load and lack of a limiter profile prevent a bounded timing attribution. All eight fixtures and sixteen framings passed; no page, shader or WebGL error was reported. Every framing adds exactly four calls and the form's expected triangles.

| Form | Quality | View | Before median [range], ms | After median [range], ms | Median difference, ms |
| --- | --- | --- | ---: | ---: | ---: |
| warren | high | structure | 1.548 [1.478, 1.675] | 1.515 [1.507, 1.632] | -0.033 |
| warren | high | docking-axis | 1.475 [1.400, 1.532] | 1.543 [1.390, 1.595] | 0.068 |
| collar | high | structure | 1.643 [1.615, 1.740] | 1.617 [1.570, 1.713] | -0.027 |
| collar | high | docking-axis | 1.388 [1.387, 1.390] | 1.408 [1.407, 1.418] | 0.020 |
| spar | high | structure | 1.533 [1.512, 1.623] | 1.565 [1.527, 1.625] | 0.032 |
| spar | high | docking-axis | 1.283 [1.277, 1.393] | 1.288 [1.280, 1.313] | 0.005 |
| works | high | structure | 1.803 [1.508, 2.032] | 1.737 [1.467, 1.905] | -0.067 |
| works | high | docking-axis | 1.783 [1.647, 1.902] | 1.787 [1.757, 2.142] | 0.003 |
| warren | low | structure | 1.057 [0.958, 1.128] | 1.012 [0.947, 1.133] | -0.045 |
| warren | low | docking-axis | 1.097 [0.995, 1.108] | 1.100 [0.993, 1.228] | 0.003 |
| collar | low | structure | 1.348 [1.302, 1.385] | 1.405 [1.348, 1.600] | 0.057 |
| collar | low | docking-axis | 1.157 [1.093, 1.530] | 1.225 [1.165, 1.263] | 0.068 |
| spar | low | structure | 1.412 [1.190, 1.583] | 1.425 [1.233, 1.548] | 0.013 |
| spar | low | docking-axis | 0.990 [0.983, 1.110] | 0.992 [0.970, 1.047] | 0.002 |
| works | low | structure | 1.175 [1.142, 1.432] | 1.162 [1.123, 1.280] | -0.013 |
| works | low | docking-axis | 1.170 [1.030, 1.453] | 1.232 [1.055, 1.637] | 0.062 |

The recorder received 720–722 frames per clip. Its largest observed rAF interval was 18.700 ms. Captured-frame counts are distinct from encoded frame counts; `video-metadata.json` records every encoded stream. Sampled high and low Collar footage and the structure stills for all forms were inspected. One recording limitation is retained openly: the first encoded frame of a clip can show the previous held view before the camera resets, confirmed in `collar-low-first-encoded-frame.png`. The subsequent sweep supplies the motion evidence. The original videos are unedited. This lead-frame artifact and the held-world target readout are not evidence of a gameplay geometry jump.


`bun scripts/measure-refinery-collision.ts` separately measures full-proxy swept collision on this host: seven shuffled blocks of 200 courier sweeps per arm, warmed proxy indexes, a docking-axis case and a first-member crossing. Each timed block consumes its impact count and checks it against the expected result. The baseline removes exactly the analytic member boxes and retains the original complete station proxy. Physics is independent of quality. These are component observations with an unprofiled limiter, not an end-to-end gameplay performance claim.

| Form | Fixture | Before median [range], ms | After median [range], ms |
| --- | --- | ---: | ---: |
| a | docking-axis | 0.001 [0.001, 0.007] | 0.001 [0.001, 0.001] |
| a | first-member-crossing | 0.018 [0.016, 0.031] | 0.048 [0.046, 0.058] |
| b | docking-axis | 0.001 [0.001, 0.001] | 0.001 [0.001, 0.001] |
| b | first-member-crossing | 0.168 [0.161, 0.173] | 0.204 [0.194, 0.211] |
| c | docking-axis | 0.001 [0.001, 0.003] | 0.001 [0.000, 0.001] |
| c | first-member-crossing | 0.034 [0.033, 0.035] | 0.054 [0.052, 0.057] |
| d | docking-axis | 0.001 [0.001, 0.002] | 0.001 [0.000, 0.001] |
| d | first-member-crossing | 0.027 [0.025, 0.028] | 0.048 [0.046, 0.051] |


## Evidence paths for the pull request

These files are outside the repository and must remain after the worktree is removed. The supervisor should list the full capture and motion paths on the PR.

- `/Users/fischer/work/cyphr/spark/seelite-looks/1539/warren-high-structure-before.png`
- `/Users/fischer/work/cyphr/spark/seelite-looks/1539/warren-high-structure-after.png`
- `/Users/fischer/work/cyphr/spark/seelite-looks/1539/warren-high-docking-axis-before.png`
- `/Users/fischer/work/cyphr/spark/seelite-looks/1539/warren-high-docking-axis-after.png`
- `/Users/fischer/work/cyphr/spark/seelite-looks/1539/collar-high-structure-before.png`
- `/Users/fischer/work/cyphr/spark/seelite-looks/1539/collar-high-structure-after.png`
- `/Users/fischer/work/cyphr/spark/seelite-looks/1539/collar-high-docking-axis-before.png`
- `/Users/fischer/work/cyphr/spark/seelite-looks/1539/collar-high-docking-axis-after.png`
- `/Users/fischer/work/cyphr/spark/seelite-looks/1539/spar-high-structure-before.png`
- `/Users/fischer/work/cyphr/spark/seelite-looks/1539/spar-high-structure-after.png`
- `/Users/fischer/work/cyphr/spark/seelite-looks/1539/spar-high-docking-axis-before.png`
- `/Users/fischer/work/cyphr/spark/seelite-looks/1539/spar-high-docking-axis-after.png`
- `/Users/fischer/work/cyphr/spark/seelite-looks/1539/works-high-structure-before.png`
- `/Users/fischer/work/cyphr/spark/seelite-looks/1539/works-high-structure-after.png`
- `/Users/fischer/work/cyphr/spark/seelite-looks/1539/works-high-docking-axis-before.png`
- `/Users/fischer/work/cyphr/spark/seelite-looks/1539/works-high-docking-axis-after.png`
- `/Users/fischer/work/cyphr/spark/seelite-looks/1539/warren-low-structure-before.png`
- `/Users/fischer/work/cyphr/spark/seelite-looks/1539/warren-low-structure-after.png`
- `/Users/fischer/work/cyphr/spark/seelite-looks/1539/warren-low-docking-axis-before.png`
- `/Users/fischer/work/cyphr/spark/seelite-looks/1539/warren-low-docking-axis-after.png`
- `/Users/fischer/work/cyphr/spark/seelite-looks/1539/collar-low-structure-before.png`
- `/Users/fischer/work/cyphr/spark/seelite-looks/1539/collar-low-structure-after.png`
- `/Users/fischer/work/cyphr/spark/seelite-looks/1539/collar-low-docking-axis-before.png`
- `/Users/fischer/work/cyphr/spark/seelite-looks/1539/collar-low-docking-axis-after.png`
- `/Users/fischer/work/cyphr/spark/seelite-looks/1539/spar-low-structure-before.png`
- `/Users/fischer/work/cyphr/spark/seelite-looks/1539/spar-low-structure-after.png`
- `/Users/fischer/work/cyphr/spark/seelite-looks/1539/spar-low-docking-axis-before.png`
- `/Users/fischer/work/cyphr/spark/seelite-looks/1539/spar-low-docking-axis-after.png`
- `/Users/fischer/work/cyphr/spark/seelite-looks/1539/works-low-structure-before.png`
- `/Users/fischer/work/cyphr/spark/seelite-looks/1539/works-low-structure-after.png`
- `/Users/fischer/work/cyphr/spark/seelite-looks/1539/works-low-docking-axis-before.png`
- `/Users/fischer/work/cyphr/spark/seelite-looks/1539/works-low-docking-axis-after.png`
- `/Users/fischer/work/cyphr/spark/seelite-looks/1539/warren-high-roll-flyby-before.mp4`
- `/Users/fischer/work/cyphr/spark/seelite-looks/1539/warren-high-roll-flyby-after.mp4`
- `/Users/fischer/work/cyphr/spark/seelite-looks/1539/collar-high-roll-flyby-before.mp4`
- `/Users/fischer/work/cyphr/spark/seelite-looks/1539/collar-high-roll-flyby-after.mp4`
- `/Users/fischer/work/cyphr/spark/seelite-looks/1539/spar-high-roll-flyby-before.mp4`
- `/Users/fischer/work/cyphr/spark/seelite-looks/1539/spar-high-roll-flyby-after.mp4`
- `/Users/fischer/work/cyphr/spark/seelite-looks/1539/works-high-roll-flyby-before.mp4`
- `/Users/fischer/work/cyphr/spark/seelite-looks/1539/works-high-roll-flyby-after.mp4`
- `/Users/fischer/work/cyphr/spark/seelite-looks/1539/warren-low-roll-flyby-before.mp4`
- `/Users/fischer/work/cyphr/spark/seelite-looks/1539/warren-low-roll-flyby-after.mp4`
- `/Users/fischer/work/cyphr/spark/seelite-looks/1539/collar-low-roll-flyby-before.mp4`
- `/Users/fischer/work/cyphr/spark/seelite-looks/1539/collar-low-roll-flyby-after.mp4`
- `/Users/fischer/work/cyphr/spark/seelite-looks/1539/spar-low-roll-flyby-before.mp4`
- `/Users/fischer/work/cyphr/spark/seelite-looks/1539/spar-low-roll-flyby-after.mp4`
- `/Users/fischer/work/cyphr/spark/seelite-looks/1539/works-low-roll-flyby-before.mp4`
- `/Users/fischer/work/cyphr/spark/seelite-looks/1539/works-low-roll-flyby-after.mp4`

The raw measurement and review evidence is in the same directory:

- `/Users/fischer/work/cyphr/spark/seelite-looks/1539/measurement.json`
- `/Users/fischer/work/cyphr/spark/seelite-looks/1539/render-run.log`
- `/Users/fischer/work/cyphr/spark/seelite-looks/1539/collision-cost.json`
- `/Users/fischer/work/cyphr/spark/seelite-looks/1539/collision-cost.log`
- `/Users/fischer/work/cyphr/spark/seelite-looks/1539/study-comparison.jsonl`
- `/Users/fischer/work/cyphr/spark/seelite-looks/1539/asset-preflight.json`
- `/Users/fischer/work/cyphr/spark/seelite-looks/1539/decisions.tsv`

## Verification and review

The required full host command ran once: `npm test && MUTATION_CONCURRENCY=4 npm run test:mutation:changed`. It returned zero. Unit results: **12,722 pass, zero fail, 222 snapshots, 748 files**, in 1,349.40 s. Mutation results: **190 mutants, 186 killed, four timed out, zero survivors, zero uncovered or errors**, in 346.80 s. Rendering modules were excluded by the existing selector. Reports are retained as `host-gate.log`, `mutation-members.json` and `mutation-station-proxy.json` in the evidence folder.

The full command began at `527003e2`. Subsequent review corrections were confined to two test files, shown by `git diff --stat 527003e2 31e60cf3` in `review-revision-diff.txt`. The narrower `git diff 527003e2 31e60cf3 -- src scripts/measure-refinery-structure.mjs` is also empty. The latest 28 targeted geometry/instrument tests and typecheck pass; the mutation dry runs and mutants used those strengthened tests on clean `31e60cf3`. This sequence is recorded rather than claiming that the full suite began on a frozen final head. The explicit worker contract allows the full command once; the supervisor owns the exact-head full rerun.

Typecheck, formatting, script lint, comment lint, production build and the output-size guard pass. Probe selection reports all 144 probes because a changed path has no owner. The worker contract explicitly limits this node to focused evidence, so only its instrument ran. This is not a smoke or full-suite browser pass. The supervisor owns the final PR browser gate.

Claude Opus 5.6 found no production collision or material defect. Its first detailed review did find a vacuous outer Collar route claim and asked for authoritative pad bounds. Those findings are addressed by four routes from inside all stay chord radii to outside the band, injected obstruction controls, real courier sweeps and zero-depth pad assertions. It also identified trail limitations; later rows append evidence and corrections without rewriting the prior record. The final delivery review follows below. The raw transcript for this exact session was not available through a supplied path, so the full transcript audit remains explicitly incomplete.

Claude Opus 5.6 returned **PASS for hand-back to the supervisor** in `delivery-review.json`. It accepted the corrected Collar band coverage, authoritative pad bounds and explicitly scoped host-gate/trail attribution. Its three remaining receipt-only findings are addressed here: the complete revision diff proves the two-test-file scope, GPU attribution is explicitly the worker record plus verified bundle hashes, and the final-review placeholder is replaced. The review is text-only and supplies no appearance approval or performance guarantee. Earlier `collision-review.txt` and `final-code-review.json` hold the production-code and test-coverage reviews and their original scopes.

Review and audit paths:

- `/Users/fischer/work/cyphr/spark/seelite-looks/1539/delivery-review.json`
- `/Users/fischer/work/cyphr/spark/seelite-looks/1539/delivery-review.txt`
- `/Users/fischer/work/cyphr/spark/seelite-looks/1539/final-code-review.json`
- `/Users/fischer/work/cyphr/spark/seelite-looks/1539/trail-audit.md`
- `/Users/fischer/work/cyphr/spark/seelite-looks/1539/evidence-validation.json`
- `/Users/fischer/work/cyphr/spark/seelite-looks/1539/measurement-provenance.json`

The principal's look verdict, exact-head supervisor rerun, final PR browser gate and Sage review remain pending. The first-frame recording artifact, held-world target display and incomplete raw-transcript audit remain disclosed limitations.

The worktree remains for the supervisor's push and review; this worker created no additional worktree and changed no other branch. This is a visual detail refinement to existing stations, rather than a new ship, station type, mechanic or screen under the changelog definition, so no changelog entry is added.

## Sage round 1 follow-up

The focused instrument now requires exactly four additional draw calls and the approved per-form triangle delta in every measured block of both structure and docking-axis views. Regression cases reject missing, partial and extra submitted work for all four forms. Reapplying this guard to the retained eight-fixture report accepted all sixteen framings and eighty blocks; `/Users/fischer/work/cyphr/spark/seelite-looks/1539/review-1-work-validation.json` records that check. This is validation of the retained evidence, not another hardware run.

The four layouts now dispatch through a complete typed form record. Their coordinates and member order remain identical to the approved study: the independent checker and all four regression hashes pass after extraction. The study checker shares its rounding helper; the geometry tests share their member vertex-count helper. The two flagged receipt phrases now use chronological wording. All five Sage findings are addressed.

The follow-up full host unit run passed **12,726 tests, zero failures, 222 snapshots across 748 files** in 1,741.60 s. It ran on the working tree subsequently committed unchanged as `6ae700e0`. The combined host command reached the mutation phase, whose clean-checkout prerequisite refused the uncommitted tree. After that commit, retrying only `MUTATION_CONCURRENCY=4 npm run test:mutation:changed` returned zero: **176 mutants, 172 killed, four timed out, zero survivors, zero uncovered and zero errors**, in 418.55 s. The unit suite was not repeated. The final follow-up commit changes only this receipt.

Typecheck, formatting, script lint, comment lint and production build also passed. The retained evidence validation and unchanged study outputs support this review follow-up; no new GPU run or appearance verdict is claimed. Logs and mutation reports remain outside the repository:

- `/Users/fischer/work/cyphr/spark/seelite-looks/1539/review-1-host-gate.log`
- `/Users/fischer/work/cyphr/spark/seelite-looks/1539/review-1-mutation.log`
- `/Users/fischer/work/cyphr/spark/seelite-looks/1539/review-1-build.log`
- `/Users/fischer/work/cyphr/spark/seelite-looks/1539/review-1-mutation-members.json`
- `/Users/fischer/work/cyphr/spark/seelite-looks/1539/review-1-mutation-station-proxy.json`
