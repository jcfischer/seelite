# Foundry roof bridges and Slipway outer curve: node #1538

## Current result

The production builders add the approved Foundry roof bridges and Slipway outer curve from study `88eb0b3746a5ab7ea16380cebdecc6f8c0aeef9e`. The historical worktree is absent; the study was read from that commit in `/Users/fischer/work/cyphr/spark/seelite` without changing its checkout. The reproducible comparison below finds identical endpoints, widths and finishes for all 408 Foundry and 370 Slipway members, with zero endpoint difference.

Run `bun scripts/check-yard-study.ts /Users/fischer/work/cyphr/spark/seelite` (or pass any local repository containing the approved commit). The checker reads that commit's original `design.ts` with `git show`, verifies source SHA-256 `d317da3772d896ab1e244632745722548e8c0953d1eb94bfa276cf16b21e4940`, evaluates the original study generator, and compares every member to production. It prints the study-derived hashes pinned by the unit test. This ties those regression hashes to independent study output rather than to an earlier production run. The successful round-one comparison is saved in `/Users/fischer/work/cyphr/spark/seelite-looks/1538/study-comparison-review-1.jsonl`.

The existing GLBs, work-light maps, work-light probe grids, access spines, drum, navigation fixtures and planetary lighting remain in place. New members use four material batches per yard, as in the approved study, and metric UVs at its 22 m tile scale. Like the Gantry integration, the addition happens before the template is shared and split into static yard and spinning drum. The original baked map stays on the original surfaces; new members have no invented bake coordinates. Steel members receive the existing station finish and planet-light binding. Ochre stays the existing service finish, which `bindStationSteel` deliberately excludes from its steel recolouring and planet-light patch; it still receives the normal PBR key and environment lighting, like the original ochre fittings. The lighting test consequently expects the parent-light patch on the three steel finishes.

The change adds 4,896 Foundry triangles and 4,440 Slipway triangles on both quality presets. It changes no asset-loading or LOD policy. It adds no downloadable asset. Appearance approval for this production integration remains the principal's gate, `cp-seelite-structure-yards`; the worker does not supply that verdict.

## Geometry and collision contract

Study coordinates are metres in the original export frame. The builder's marker-derived transform remains the rendering authority. Foundry's station frame translates by `(0, 370, aperturePlaneM − 715)`. Slipway rotates `(x, y, z)` to `(x, −z, y)`, then translates by `(0, −620, aperturePlaneM − 645)`. Loader-backed tests compare the analytic frame with the actual shipped export at every member endpoint, within 1 mm. Slipway's export has a small float32 rotation residual, below that bound.

Each square beam has one matching oriented box in the station's static frame. Rendering and collision share the member pose, while the frame check independently reads the shipped GLB marks. Tests use each installed mesh's actual world matrix, put every rendered corner inside its corresponding convex box within 1 mm, and compare both ends of all three box extents to the rendered corners. Convexity consequently holds the entire beam surface. All 778 boxes have conservative XY bounds outside the complete docking cylinder, including the bay behind the plane. No proxy fills a whole truss bay. The fitter excludes the analytic group so regenerating the unchanged GLB proxies cannot add it twice.

No flight collision solver, separation distance, contact tolerance, advancement target or iteration limit changes. The new widths exceed the existing 0.7 m minimum extent. A 200 m sweep at `MAX_DT` meets every one of the 778 new members with an impact before the end of the tick and no ghost. The existing all-form arrival, launch, aperture, restore and cruise checks exercise the complete station proxies.

Attachment checks seed members where their ends reach the shipped static yard's triangle surfaces, excluding the rotating drum, then traverse intersecting oriented member boxes. Both structures have no floating component. The three named pressurised access meshes retain their original geometry in both yards. Slipway's pre-existing access spine still occupies the middle of the omitted curve at its own height; the checked route passes below it. Existing shipyard checks retain the 1.5 m vertex-coverage and 10 m empty-space limits and the swept docking opening.

Gap tests now cover continuous 16 m radius tubes along explicit polylines against the complete static station proxy. In study metres, Foundry's between-bridge routes run from x = −400 to 400 at (y, z) = (420, 160) and (390, −121). Six over-bridge routes run along z ±70 m about each bridge centre at x = ±240, y = 470. Slipway's route joins one-degree waypoints from 157° through 203°, at radius 732 m and y = −90. Each straight segment is divided into intervals at most 1 m long, and every endpoint is checked with radius 16 m plus half its interval length. Every point on a segment is within that extra radius of a checked endpoint, so these checks cover the entire tube, including above and below its centreline. A synthetic obstruction between samples and off the centreline makes the test fail; nearby chords still test solid. These are clearance proofs for those static routes, not a general flight or manoeuvring claim.

The earlier isolated points did not establish continuous passages. In particular, the front Foundry crossing at y = 390, z = 160 meets existing fittings near x = ±220 and ±260 between the old samples. The revised front route uses y = 420; a negative check retains the obstruction at (260, 390, 160). Geometry and collision tolerances were not changed to clear the test.

### Effect on the docking computer

The solid roof bridges make the docking computer refuse more starts that close in fast beside the Foundry. A refusal there comes too late to help: the ship hits the yard shortly after it.

The pinned case is an Explorer engaged at `direction(79, 120)`, 1.4 km from the station's centre and closing at 0.5 km/s. It docked before this change. It is now refused with `no-route` after one second, with 102 m to the nearest solid and 0.25 km/s of speed left. Flown on with the throttle at zero, it hits the yard 0.4 seconds later for 175 damage. Eight other fixed stick and throttle inputs also ended in a hit.

A sweep flew an Explorer from 480 coasting starts (120 directions, 1.4 and 2.5 km, 0.3 and 0.5 km/s) for up to 30 seconds and carried on with the throttle at zero after a refusal. On main at `f176d441`, 6 starts are refused. With this change 8 are, the added ones being directions 79 and 82. Every refused start hits the yard, on main too, for 20 to 233 damage; the Explorer's shield pool is 194. All of them start at 1.4 km and 0.5 km/s. No start hit the yard before a refusal.

`tests/computer-avoidance.test.ts` used the pinned start as its Foundry case for coasting past the parts. The case now starts at 1.5 km, where the ship docks. A separate test holds the 1.4 km start to its refusal and ends there. The computer and its tolerances are unchanged.

The sweep's script and output are `foundry-refusal-sweep.py`, `foundry-refusal-sweep-main.log` and `foundry-refusal-sweep-branch.log` in `/Users/fischer/work/cyphr/spark/seelite-looks/1538/`.

## Asset preflight

Both source GLBs remain unchanged and decode through the production loader in geometry tests. They measure 8,242,988 bytes for Foundry and 5,416,520 bytes for Slipway. `npm run build` checks every emitted file against the existing 25 MiB deployment limit. The additive geometry is ordinary batched boxes; it introduces no compression or quantization step. Shared geometry and material ownership follows the existing builder, including per-station finish copies and repeated construction/disposal.

Unchanged shipped GLB SHA-256: Foundry `3d5af322e16fd38e901367e445367646c3e5d5d55793e0388d0e075e6f64e075`; Slipway `9a8d92d900c7702eb28139446f7731afbf7c4af41a5631a089c573b9b871bf9c`.

## Focused browser evidence

The repeatable instrument is `scripts/measure-yard-structure.mjs`. It builds the production bundle before acquiring the GPU lock. Run:

```sh
SEELITE_PROBE_RENDERER=hardware node scripts/measure-yard-structure.mjs
```

It serves the built Vite bundle, retains the tree identity guard and machine GPU lock, and fulfils the analytics script locally. World seed 42, systems 9 (Foundry) and 1 (Slipway), a 1440 × 900 viewport at device scale 1, and both quality presets identify the fixtures. Shown/hidden structure arms share one held world, camera and complete lighting path. These are two focused framings per fixture, not a full canonical view set.

The cost claim is incremental whole-render wall time for adding the members at those framings. Each arm has five shuffled blocks of 60 renders, with a 1 × 1 readback fence before and after the timed block. The instrument records submission time, draw calls, submitted triangles, WebGL errors and page errors. It does not treat an unqualified GPU timer as a measurement. Medians and ranges are retained in `measurement.json`. Motion recordings use a deterministic camera sweep with roll through a held world; they demonstrate rendered continuity, not flight physics, and their cadence includes recording overhead. Gameplay clearance rests on the collision and docking tests.

The first browser attempt stopped before boot on the session sandbox's macOS IPC denial. It produced no browser evidence. The successful acquisition waited over ten minutes after that lock release, as required.

The focused run passed on `6718856191c7c99c350699205a25813e5b4c752e`, from 2026-12-28T05:09:45.453Z to 2026-12-28T05:13:54.005Z. The renderer was `ANGLE (Apple, ANGLE Metal Renderer: Apple M5 Pro, Unspecified Version)`, on an 18-core Apple M5 Pro. The host load averages were 4.91 / 6.01 / 5.04 at start and 9.73 / 6.67 / 5.47 after the captures and video encoding. Unit/mutation work and model review had finished before this run. No page, shader or WebGL error occurred. Every fixture retained one work-light map and the planetary binding. The built script hashes are in `measurement.json`.

The timing comparison is **inconclusive as a bounded regression or speedup claim**: the run did not profile the hardware limiter or qualify a physical throughput ceiling, and several arm ranges overlap. These are observed whole-render wall times, with known rendering work and zero reported errors. Resolution and production flags match between arms; shuffled repeats reduce order bias. Draw counts establish a definite four-call addition on both presets, with the expected 4,896 or 4,440 submitted triangles.

| Yard | Quality | Framing | Before median [range], ms | After median [range], ms | Median difference, ms |
| --- | --- | --- | ---: | ---: | ---: |
| foundry | high | structure | 1.822 [1.813, 1.825] | 1.865 [1.862, 1.867] | +0.043 |
| foundry | high | docking-axis | 2.253 [2.217, 3.152] | 2.432 [2.250, 3.233] | +0.178 |
| slipway | high | structure | 1.690 [1.680, 2.153] | 1.710 [1.697, 1.798] | +0.020 |
| slipway | high | docking-axis | 1.848 [1.805, 2.268] | 1.988 [1.833, 2.230] | +0.140 |
| foundry | low | structure | 1.272 [1.263, 1.295] | 1.303 [1.298, 1.792] | +0.032 |
| foundry | low | docking-axis | 1.965 [1.898, 2.165] | 2.008 [1.897, 2.103] | +0.043 |
| slipway | low | structure | 1.383 [1.273, 1.438] | 1.350 [1.292, 1.858] | -0.033 |
| slipway | low | docking-axis | 1.575 [1.438, 2.058] | 1.735 [1.462, 1.923] | +0.160 |

Each flyby is 12 seconds. Captured frame counts range from 708 to 722. The observed recording-time rAF median is 16.7 ms in every clip; the largest interval is 51.6 ms in the high Slipway after clip. This includes capture overhead and is not a claim about uncaptured gameplay cadence. Inspection of the saved captures confirmed the intended structures and docking faces are in frame with the cockpit visible. Appearance acceptance remains pending.

## Full evidence paths for the pull request

The supervisor should list these full paths on the PR. They are outside the worktree and are not committed.

- `/Users/fischer/work/cyphr/spark/seelite-looks/1538/foundry-high-structure-before.png`
- `/Users/fischer/work/cyphr/spark/seelite-looks/1538/foundry-high-structure-after.png`
- `/Users/fischer/work/cyphr/spark/seelite-looks/1538/foundry-high-docking-axis-before.png`
- `/Users/fischer/work/cyphr/spark/seelite-looks/1538/foundry-high-docking-axis-after.png`
- `/Users/fischer/work/cyphr/spark/seelite-looks/1538/slipway-high-structure-before.png`
- `/Users/fischer/work/cyphr/spark/seelite-looks/1538/slipway-high-structure-after.png`
- `/Users/fischer/work/cyphr/spark/seelite-looks/1538/slipway-high-docking-axis-before.png`
- `/Users/fischer/work/cyphr/spark/seelite-looks/1538/slipway-high-docking-axis-after.png`
- `/Users/fischer/work/cyphr/spark/seelite-looks/1538/foundry-low-structure-before.png`
- `/Users/fischer/work/cyphr/spark/seelite-looks/1538/foundry-low-structure-after.png`
- `/Users/fischer/work/cyphr/spark/seelite-looks/1538/foundry-low-docking-axis-before.png`
- `/Users/fischer/work/cyphr/spark/seelite-looks/1538/foundry-low-docking-axis-after.png`
- `/Users/fischer/work/cyphr/spark/seelite-looks/1538/slipway-low-structure-before.png`
- `/Users/fischer/work/cyphr/spark/seelite-looks/1538/slipway-low-structure-after.png`
- `/Users/fischer/work/cyphr/spark/seelite-looks/1538/slipway-low-docking-axis-before.png`
- `/Users/fischer/work/cyphr/spark/seelite-looks/1538/slipway-low-docking-axis-after.png`

The matched motion files are:

- `/Users/fischer/work/cyphr/spark/seelite-looks/1538/foundry-high-roll-flyby-before.mp4`
- `/Users/fischer/work/cyphr/spark/seelite-looks/1538/foundry-high-roll-flyby-after.mp4`
- `/Users/fischer/work/cyphr/spark/seelite-looks/1538/slipway-high-roll-flyby-before.mp4`
- `/Users/fischer/work/cyphr/spark/seelite-looks/1538/slipway-high-roll-flyby-after.mp4`
- `/Users/fischer/work/cyphr/spark/seelite-looks/1538/foundry-low-roll-flyby-before.mp4`
- `/Users/fischer/work/cyphr/spark/seelite-looks/1538/foundry-low-roll-flyby-after.mp4`
- `/Users/fischer/work/cyphr/spark/seelite-looks/1538/slipway-low-roll-flyby-before.mp4`
- `/Users/fischer/work/cyphr/spark/seelite-looks/1538/slipway-low-roll-flyby-after.mp4`

Raw timing blocks, build hashes, renderer, errors and clip metadata: `/Users/fischer/work/cyphr/spark/seelite-looks/1538/measurement.json`.


## Delivery checks and review

### Sage round 1 follow-up

All eight findings are addressed. The instrument separates page boot, yard controls and per-view measurement, with waypoints keyed by form. Reports start with `passed: false`, append thrown failures to `errors`, and set `passed: true` only after the final error check. Two subprocess regressions inject an Error and a thrown string at fixture boot; both reproduced the empty error list before the correction and now assert a failed report, an end time and lock release.

The surface-containment test pairs members with their boxes before filtering by finish. Production member calls name their finishes instead of indexing the finish table. The receipt and source doc use the geometric term “curve”. Study provenance and continuous clearance coverage are described above.

The AST comparison against `2d9cca64` found all seven browser evaluation callbacks unchanged apart from moving the exact two-form waypoint table into the controls argument. Its executable check and output are `/Users/fischer/work/cyphr/spark/seelite-looks/1538/check-yard-extraction-review-1.mjs` and `/Users/fischer/work/cyphr/spark/seelite-looks/1538/extraction-review-1.log`. Existing captures and cost observations above retain their original revision and date; this pass did not recapture them or claim a new browser pass. The supervisor's final browser gate and the principal's appearance verdict remain pending.

Typecheck, formatting, script lint, comment lint, build and its output-size guard pass. The finish-pass full host suite passed all 11,889 tests across 717 files, with zero failures. Its output is retained in `/Users/fischer/work/cyphr/spark/seelite-looks/1538/review-round-1-host-checks.log`. The chained mutation command then refused the uncommitted checkout before running mutants; it requires a clean commit.

On clean implementation commit `fe1b97cd`, `MUTATION_CONCURRENCY=4 npm run test:mutation:changed` passed in 237.87 seconds: 143 mutants across station-proxy and yard-structure-members, 140 killed and three timed out, with zero survivors, uncovered mutants or errors. The selector excluded the rendering modules. Its output is `/Users/fischer/work/cyphr/spark/seelite-looks/1538/review-round-1-mutation.log`; JSON reports are retained in that folder as `review-round-1-station-proxy.json` and `review-round-1-yard-structure-members.json`. The final receipt commit changes documentation only; the implementation tested by both gates is unchanged.

### Initial implementation checks (historical)

The targeted shipyard, Gantry, station-proxy and collision-stations checks pass. The new structure tests cover attachment, frames, UV scale, lighting preservation, surface containment, gaps and all-member sweeps. Typecheck, formatting, script lint, comment lint and build pass. The full host suite ran once: 11,883 passed and three failed. The failures were this instrument missing its required shader tally and a duplicated service-ochre material name in the two new structures. The corrections are in `67188561`; the original fittings keep their material identity, and the addition uses a dedicated ochre name, as Gantry does. All 48 affected tests across station-steel, script-gates, yard-structure, gantry-truss and shipyard-flight pass on rerun. The whole suite was not repeated, following the worker instruction. The supervisor owns the final full rerun.

`MUTATION_CONCURRENCY=4 npm run test:mutation:changed` passed on `67188561`: 136 mutants across station-proxy and yard-structure-members, 133 killed and three loop mutants timed out, with zero survivors and zero errors. Rendering modules were excluded by the existing selector. The run took 248.96 seconds. Output-size verification of the measured production bundle also passed. Full initial output, corrected test output and mutation reports are retained in the external evidence folder.

Before the browser run, `probe:select` reported 144 probes with unknown broad impact. This worker ran only the node-specific focused instrument, as instructed; it did not claim a smoke or full-suite browser pass. The supervisor owns the final browser gate.

A read-only second opinion found no runtime rotation, scale, collision-tolerance or resource-ownership defect. Its evidence findings were addressed by using the built bundle for timing and by separating visual camera motion from the gameplay clearance claim. Supervisor Sage review, the full host-suite rerun on the final commit, the final PR browser gate and the principal's look verdict remain merge gates. No full probe suite or full view set was run.

The drum clearance measurement reads the shipped capsule geometry: both drums fit radius 222.500 m and axial span −49.740 to 401.800 m. Foundry has 88 new boxes sharing that span and at least 412.516 m conservative radial clearance. No new Slipway box shares the drum axial span. See `/Users/fischer/work/cyphr/spark/seelite-looks/1538/drum-clearance.log`.

Claude Opus 5.6 returned PASS on the implementation at `8ad332d1`, after the geometry-test corrections and before the ochre-name and shader-tally corrections in `67188561`. Those later corrections have the 48-test rerun as evidence. A separate Claude delivery-claims audit returned PASS after the browser run, while explicitly retaining the pending gates. The reports and three-failure disposition are saved alongside the evidence. The decision trail audit is limited to this run's recorded actions and logs; a complete raw session transcript was not supplied to the reviewer. Neither review stands in for the supervisor's Sage gate.
