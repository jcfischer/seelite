# Node #1704 — bright-star glow

The base already contains the rendering correction. PR #1677, commit
`9d60d7da`, added `taperBloom` and its call when the flight bloom pass is built.
This branch preserves that correction and adds a rendered regression. There is
no production rendering change in this branch.

## Cause and reproduction

The reported blue star is still at pixel (557, 170) in the held
`lost-ship-explosion` fixture: canonical seed, 1440 × 900, default High quality.
All readings here used ANGLE Metal on Apple M5 Pro, rather than the M1 Pro of
older receipts.

Restoring the coefficients returned by Three.js's own
`getSeperableBlurMaterial` reproduces the square. Switching only bloom off
removes the patch while retaining the star core. Restoring the shipped
coefficients removes the square. The sky, sprite shader, exposure, resolution
and camera stay the same between these arms.

The vendor blur carries substantial weight to the last sample, then stops.
Its horizontal and vertical passes give the point a square footprint. The
existing taper reduces the end weight relative to the centre to about 1.1%.
The stage comparisons establish the cause; the coefficient rule explains it.

The historical ref `b9643ede` is not present in this checkout. The
reference captures restore the vendor kernel in the current scene; they are
explicitly labelled as a reconstructed kernel reference, not as that old build.
The parent of `9d60d7da` constructs the same vendor pass without the taper call.

## Browser regression

`scripts/probe-star-glow.mjs` stands the canonical lost-ship fixture, finds the
bright core within twelve pixels of the reported location, then holds that
location for every arm. It subtracts a stars-hidden frame from the stars-drawn
frame and samples 32 directions at radii of 6 and 12 pixels. The outer ring
crosses the reported square's edges and corners.

| Arm | Core blue | Mean added blue at 6 px | Mean at 12 px | Range around 12 px |
| --- | ---: | ---: | ---: | ---: |
| Vendor kernel | 249 | 25.750 | 8.438 | 18 |
| Shipped taper | 250 | 33.875 | 8.625 | 2 |
| Bloom off | 249 | 0 | 0 | 0 |

The limit is six blue levels of variation around the outer ring. The check
also requires a core of at least 200, a visible inner halo of at least eight
added blue levels and a fall of at least eight levels between the rings.
Turning bloom off, hiding the star or drawing a uniform patch cannot pass by
making the ring uniformly dark or flat. Synthetic round, square, missing-halo
and sloping-background cases exercise the scorer in `tests/star-glow.test.ts`.

Removing only the existing taper call and using the probe runner's fresh dev
server gives **4/5**, with the glow assertion red and an outer range of 18.
Restoring the call gives **5/5**, with a range of 2. These were isolated,
hardware-lane, one-probe runs. The branch keeps the call unchanged.

The final replay on `3e1c15f1` also passed **5/5**, including the camera-matrix
and drawing-buffer checks. It reproduced every reading in the table above.
It ran only `probe-star-glow.mjs`, not the full browser suite.

The probe also reads the backdrop camera's world matrix in every arm. The
comparison checks those matrices and the world clock, as well as sampling the
same pixels. Bloom is registered as a shared renderer root: adding the star
probe must not narrow a future global kernel edit to just that one scene. A
routing regression failed with star-only ownership and passes with shared
ownership. Game code and browser launch behavior are unchanged by this routing
addition; the local browser runs cover the new probe, while the supervisor owns
the reviewed-head browser gate.

An earlier direct mutation replay was invalid: Vite served its cached module
with the call still present after the file changed. The served module was
inspected, the server restarted, and the failing replay repeated through the
runner's fresh server. No claim relies on that stale replay.

## Other glow and cost

The comparison below measures the **earlier, already shipped** kernel change.
This branch does not retune any engine, lamp, explosion, sun or bloom setting.
The kernel acts on every bright input, so its effects beyond stars are reported
here rather than described as star-only.

In the held sun frame, circular regions of radius 22 pixels cover the courier's
engine at (720, 694), red navigation lamp at (632, 659) and green navigation lamp
at (807, 659). An annulus of 82–160 pixels about (720, 450) covers the sun's
halo. In the held lost-ship frame, an annulus of 60–190 pixels about (720, 450)
covers the explosion. These are measurements of composited regions, not isolated
light sources. A changed pixel differs by more than four codes in any RGB
channel; mean RGB is the arithmetic mean of displayed channel codes.

| Region | Vendor mean RGB | Shipped mean RGB | Pixels changed >4 | Largest channel difference |
| --- | ---: | ---: | ---: | ---: |
| Engine | 71.38 | 72.82 | 225 / 1,517 (14.83%) | 8 |
| Red lamp | 45.06 | 45.53 | 91 / 1,517 (6.00%) | 13 |
| Green lamp | 47.32 | 47.95 | 107 / 1,517 (7.05%) | 12 |
| Explosion | 71.40 | 72.63 | 29,196 / 102,092 (28.60%) | 43 |
| Sun halo | 56.17 | 56.13 | 0 / 59,292 | 1 |

The sun halo is unchanged beyond one code at this framing. The other regions
do move under the already shipped taper, particularly the explosion. The paired
images in `cost/` show those changes for the principal to judge.

No measurable throughput difference appeared in the sampled scenes. Each arm
has twelve alternating blocks of 120 full `Game.render(0)` calls, with ten warm
renders before each timed block and a one-pixel `readPixels` drain at its end.
Block order reverses on alternate pairs. The normal animation loop is held;
its counter and the game clock are checked before and after. Every block drew
120 frames and returned no GL error; there were no page or shader errors.

| Scene | Vendor median ms (range) | Shipped median ms (range) |
| --- | ---: | ---: |
| Cockpit / station fixture | 2.5475 (2.4033–2.8608) | 2.5892 (2.3800–2.8483) |
| Sun fixture | 0.3550 (0.3425–0.5192) | 0.3642 (0.3442–0.3983) |
| Lost-ship explosion | 0.4438 (0.3933–0.5042) | 0.4392 (0.3900–0.5083) |

A two-sided paired sign-flip check over all 4,096 assignments gives p = 0.612,
0.790 and 0.588 respectively. The paired mean deltas are +0.0163, −0.0060 and
−0.0049 ms; none distinguishes a kernel cost change from the observed variation.

These are saturated full-render throughput costs, not presented frame periods
or player FPS. Both sides use default High, render scale 1, 1440 × 900,
antialiasing 0, and the same strength/radius/threshold. Vsync and frame-rate
limiting are disabled for this measurement. CPU profiles taken outside the
timed blocks show draw submission/program/uniform work in the cockpit and
matrix work plus readback in the smaller scenes. They do not isolate GPU time;
the absolute bottleneck remains unresolved, so no hardware speedup is claimed.
The starting load average was 7.20 / 6.22 / 5.28 on 18 cores. The probe lock
was held throughout the run.

## Evidence and review

On the clean implementation head `3e1c15f1`, the one full host run passed
**11,701 tests across 701 files**, with zero failures, 222 snapshots and
20,292,065 expectations (2,051.71 seconds). The changed-code mutation run
completed with zero eligible files, zero mutants and zero survivors; this
branch changes no production module. Build, formatting, lint and comment lint
also passed. Build checked the TypeScript project and the 25 MiB asset limit.
The final receipt update changes prose only.

The complete canonical capture was attempted. It stopped at
`chart-hover-crowded`: the placed pointer was at x ≈ 3,221 on a 1,440-pixel
viewport and the required hover label was absent. A separate run of the
repository's unmodified capture script, requesting only the two chart views,
also failed on `chart-hover-crowded`, this time at the post-shutter readback.
The label was gone while pointer events kept the same coordinates and changed
their target between canvas, footer and button. The isolated chart was not
reached in that control run.

There is no diff from the base in `src/` or `scripts/capture-views.mjs`. The
view-set edits add only node coverage and captions. Under the worker SOP's
baseline-failure rule, this unrelated capture failure is left unchanged. The
measurement wrapper records chart assertion failures and continues the other
views; it preserves the assertions and refuses a full-set manifest when any
view is missing. A partial comparison is not a full canonical pass, and this
acceptance criterion remains open until the unavailable chart captures pass.

The completed comparison contains **126 of 128 canonical views**, with both
kernels captured in each available view, including both reported star frames.
Every one of the 252 PNGs decodes at 1440 × 900. The only missing views are
`chart-hover-crowded` and `chart-hover-isolated`; the latter failed its
post-shutter hover assertion in the continuation. `canonical/index.html` is
explicitly marked partial, names those gaps and links the available pairs.
Only `partial-manifest.json` files are written: the capture exits 1 rather
than issuing a full-set manifest with missing views.

One continuation lost its browser during the next asteroid-field boot. The
fresh-browser retry passed that boot and all remaining field views; the
closure's cause is unknown. A later stop was in the external measurement
wrapper: it required a zero stored RAF handle, while the NPC fixture cancels
that handle without clearing its value. The wrapper now checks stable actual
render counts, its frame counter and the world clock before the pair, and
refuses any extra render during either shutter. All eight NPC pairs pass that
check. None of these instrument changes edits the game's
renderer or the repository's canonical capture script.

The comparison preserves the first capture's `07f4ad95-dirty` provenance.
Application rendering files, assets and build inputs are identical between
that commit and the tested implementation head `3e1c15f1`; the later branch
changes are probe checks, view metadata, tests and this receipt. The vendor
reference changes only the kernel at the shutter in each held scene.

Evidence stays outside the repository at
`/Users/fischer/work/evidence/node-1704/`:

- `probe-without-taper-restarted.log`: the 4/5 regression replay.
- `probe-shipped.log`: the restored 5/5 run.
- `probe-shipped-final.log`: the final 5/5 replay on `3e1c15f1`.
- `star-comparison.html`: the three stage images, magnified without changing
  their source pixels, with links to the full frames and raw readings.
- `probe/`: six stage screenshots and the raw RGBA crops in `readings.json`.
- `kernel-diagnostic/`: the initial vendor, shipped, bloom-off and stars-hidden
  images and scanlines.
- `chart-control.log`: the unmodified capture script's chart-only failure.
- `canonical.log` and `canonical-resumed.log`: the broad capture attempt and
  continuation, with every completed pair recorded in
  `canonical/shipped-taper/capture-progress.json`.
- `canonical-final.log` and `canonical-npc.log`: fresh-browser continuations
  and the measurement wrapper's RAF-handle correction.
- `canonical/index.html`: the validated 126/128 paired review sheet;
  `canonical/*/partial-manifest.json` lists the available and unavailable views.
- `cost/results.json`: every timing block, configuration, error count and CPU
  profile summary; `cost/*-profile.json` contains the full profiles.
- `cost/glow-regions.json`: the composited-region measurements above.
- `cost/paired-statistics.json`: paired timing differences and the exact
  sign-flip results.
- `build.log`, `format.log`, `lint.log`, `comments.log`, `unit.log` and
  `mutation.log`: the completed host checks.
- `measure-star-glow.mjs`: the cost and supplementary image instrument, run
  from this checkout with `PROBE_ORIGIN=http://127.0.0.1:5174` and
  `SEELITE_PROBE_RENDERER=hardware`.

The worker does not approve the look. Principal approval and the
`star-glow-not-square` close gate remain with the supervisor and principal.
There is no major changelog entry: this branch adds verification of an existing
internal rendering correction.

The worker stopped its Vite server (PID 18883) after the captures. No additional
worktree was created. The assigned worktree stays for the supervisor's required
verification and branch handoff; the captures and measurement output are
already outside it.
