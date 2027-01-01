# Node #1808: the post-death boot check

Host: Apple M5 Pro, 18 cores, hardware renderer (ANGLE Metal). Other sessions
shared the machine throughout.

## Cause

Base `e04bfed7`, `npm run probe:one -- death --show-output`: `probe-death.mjs`
was killed at 600.0 s at peak load 6.8. Every step was still completing, so it
was not a game hang.

- **Accumulated boot cost.** The probe boots the game many times, and each boot
  took about 31 s. A CPU profile put about 15 s of it in `measureThroatSteps`,
  which raycast every vent of every authored hull, once per drive glow, against
  every triangle.
- **A stale assertion.** Two warning paint rows were red with 0 pixels moved.
  Since node #1716 the Courier's readouts are drawn in the deck's DOM, and the
  probe still read the `notices` canvas face, which is no longer painted. The
  warning itself was on screen.

## Repair

- `src/throat-ray.ts` hands three's raycaster only the triangles a ray's line
  can cross, and skips a mesh whose bounding sphere the ray misses. The dump of
  all throats on seed 42 was byte-identical before and after the first of these,
  with the authored hulls installed; the sphere rejection came later, from
  review, and rests on the ray tests.
- The warning rows screenshot the first notice's words and keep the amber
  floor, the repeat control and both negative controls.
- The `probe-death.mjs` quarantine entry is removed. No boot, check or
  threshold in the probe was removed or changed.

## Timeline

Seconds from navigation, one dock flush and one death on seed 42.

| Step | Base | Repaired |
| --- | --- | --- |
| ready | 31.04 | 18.98 |
| death | 31.04 | 18.98 |
| slot written | 31.04 | 18.98 |
| unload, after the death sequence | 35.27 | 23.21 |
| reload | 35.31 | 23.25 |
| ready after reload | 66.86 | 41.60 |

On base the probe reached its warning paint rows about 500 s after it took the
lock.

## Test seam

`tests/death-probe-recovery.test.ts`: 6 tests. It holds the
prefiltered rays to the hits of a whole-mesh raycast, the reload wait to a
failure when no reload comes, and the paint gate to a failure on a missing or
red row. Failing control: with `reachableSurface` returning every mesh, the ray
test fails (2,077,200 triangles against a limit of 207,720).

## Probe runs

| Run | Revision | Wall | Peak load | Result |
| --- | --- | --- | --- | --- |
| base | `e04bfed7` | 600.0 s | 6.8 | killed |
| first repair | `b96fdace` | 474.2 s | 4.1 | 95/96 |
| isolation 1 | `3581f0b7` | 472.0 s | 8.8 | 96/96 |
| isolation 2 | `3581f0b7` | 475.3 s | 11.1 | 96/96 |
| smoke | `c2c0bdee` | 483.8 s | 10.8 | passed, gating |
| review round 1 | `8dbe005e` | 484.9 s | 14.4 | 96/96 |

The 95/96 was the clip taking in the notice row's orange border, so the red
control counted as amber. `3581f0b7` clips to the words.

- Isolation: `npm run probe:one -- death.mjs --show-output`, with
  `PROBE_LOCK_WAIT_MS` raised to outlast another session's captures.
- Selection: `npm run probe:select -- --base origin/main --head HEAD` chose all
  150 probes, because emptying the quarantine list edits the file outside its
  entries.
- Smoke: `npm run probe:smoke -- --base origin/main --head HEAD`, 4/4 gating
  probes in 586 s: boot, production boot, live cockpit and death.

Logs, outside the repository: `before.log`, `iso1.log`, `iso2.log` and
`smoke.out`.

## Left open

- `bootedGame` states a 20 s budget, and a measured boot of 31.6 s returned
  without throwing. The shared guard was not changed.
- The run has about 115 s of margin under the 600 s limit.
