# Planet signature repeat clock — node #821

The surface-signature comparison now holds one world-clock value during each
capture. Placement and capture run in one page evaluation. Each capture restores
the live clock in `finally`. The game renderer and its surface shaders are unchanged.

On 2026-11-30, the unchanged branch base `b5f3aa71` passed all 114 checks in
`npm run probe:one -- planet-surfaces --show-output --log /tmp/node821-before.log`.
Its weight-8 gap was 5.8 times repeat noise against a required margin of 5.
This was an intermittent failure, not a consistently red current base.

Advancing the world clock by 30 seconds before the repeat sweep reproduced the
reported failure. Combining placement and capture without holding the sample
clock still left weight 8 below the margin. The repeat was measuring a changing
scene, so its noise floor depended on elapsed time.

The committed regression advances the clock before repeats and reads each
rendered body's time uniform. Removing the sample-clock assignment reproduces
both failures. A diagnostic copy ending after the signature section produced
this output before the fix (exit 1):

```text
FAIL  signature sweeps render at one clock despite time passing between repeats — all initial and repeat views at 4002.678s, with a 30s repeat gap
FAIL  and that does not turn on the spread weight — gap stays at least 5× the floor at 4/5 weights in [1, 2, 3, 5, 8]
42/44 checks passed
```

That regression was committed before the clock assignment. It belongs in the
browser probe: a unit test of this sampling path would replace the live renderer
and browser scheduling with mocks.

With the assignment, the same 30-second regression interval clears all five
weights. At weight 8, the measured gap is 27.0, repeat noise is 2.84, and their
ratio is 9.5. The weight list, margin, subject set, descriptor, and assertions
that compare class differences remain in place.

The complete affected hardware run is recorded at `/tmp/node821-after.log`.
The renderer is ANGLE Metal on Apple M5 Pro. The worker runs only the affected
probe; the supervisor owns the final browser gate. This is internal probe work,
so it does not meet `src/changelog.ts`'s definition of a major player change.

Verification on this host:

- `npm run probe:one -- planet-surfaces --show-output --log /tmp/node821-after.log`: 115/115 checks passed, exit 0.
- `bun test tests/planet-surfaces.test.ts`: 14 passed, 0 failed.
- `npm test`, run once before the final commit: 8,788 passed, 0 failed across 533 files. Full output: `/tmp/node821-npm-test.log`.
- `npm run build`: passed, including typecheck and the distribution size gate.
- `npm run lint:comments`: passed.
- Biome format and lint for the changed probe: passed.
