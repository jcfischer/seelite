# Node #1688: the Rampart's scale in the cockpit

## Current result

The Rampart carries armour plates, service trenches, pressure locks, stencils,
sensor banks and service panels on its authored hull. A berthed Rampart in the
shipyard also shows a tethered technician at lock C 04 and a passing Mite.
The principal's approval of the in-game appearance (`cp-rampart-scale`) is
pending.

## Contract

- The fittings are procedural and draw-only. `src/models/rampart-dreadnought.glb`
  is unchanged and no asset or request was added.
- Hull dimensions, collision, combat, docking, traffic and saves are not
  touched. Vent, muzzle and navigation-light measurement ignores the fittings.
- The plates are drawn at every range. The `fitting` tier is drawn within 2.5 km
  of the camera and the `fine` tier within 0.7 km. Low quality drops the fine
  hardware and lettering.
- Fittings stay fixed while the habitat turns on the game clock.
- The other flank mirrors the studied one and carries lock C 03.
- The technician and Mite exist only on the yard's display ship, within 3 km.
  `src/eva-fittings.ts` is written for the Bastion build (node #1680) to reuse.

## Geometry and install

- Fitting triangles: plates 31,576, approach tier 148,368, close tier 59,984, on
  a hull of about 2.3 million.
- Install build: about 122 ms headless in total. The work yields between steps,
  and the largest step measured in the browser was 18.6 ms.

## Frame cost

Apple M5 Pro, ANGLE Metal, 1920×1080, seed 47, shipyard ERARLE, busy yard.
"Before" is the same build with the armour and yard service hidden, not a build
of `main`.

| Quality | Added draw calls | Added triangles |
| --- | --- | --- |
| High | 12 | 255,892 |
| Low | 10 | 195,908 |

With vsync on, the median frame stayed at 16.7 ms in every arm. With vsync off,
median milliseconds, before → after:

| View | High | Low |
| --- | --- | --- |
| Bay overview | 4.6–4.7 → 4.8–5.0 | 4.0–4.1 → 4.2–4.4 |
| Keel overview | 3.5–3.6 → 3.6 | 2.8–2.9 → 3.0 |
| Serviced, wide | 3.7–3.8 → 3.8–3.9 | 3.1 → 3.3–3.4 |
| Serviced, close | 3.6–3.7 → 3.8 | 3.1–3.3 → 3.2 |

The 95th percentile of the close serviced view at High rose from 4.4–4.6 ms to
6.5–7.1 ms; the samples were noisy.

## Verification

- `tests/rampart-armour.test.ts` covers tiers, low quality, measurement
  exclusion, the habitat's swept volume, the technician, the Mite and model
  swaps.
- Probes run alone and green: `boot`, `live-cockpit`, `production-boot`,
  `chase-view`, `model-queue`, `shipyard`.
- Canonical view set: 126 of 128 views on the GPU lane. `chart-hover-crowded`
  and `chart-hover-isolated` lose their labels in the harness, as the node #1651
  receipt records.
- Transitions were captured at 0.66, 0.76, 2.4 and 2.75 km.
- Frame-to-frame difference over the opening four seconds of the flyby was
  1.22 before and 1.33 after. Later frames differ more (3.93 and 7.05) because
  the added detail is in motion.

Not verified: the cold-install stall on a release boot, and a GPU profile of a
release build.

The changelog sentence in `src/changelog.ts` needs the principal's approval
before the merge.

## Captures

Not committed. All are in
`/Users/fischer/work/cyphr/spark/seelite-looks/1688/` on the build machine:

- `matched-views/`: `1-bow`, `2-armour`, `3-service-trench`, `4-citadel-lock`,
  `5-aft`, `6-approach-2km` and `7-lock-pass`, each `-before` and `-after`, plus
  `extra-*` stills
- `cockpit-flyby-before.mp4`, `cockpit-flyby-after.mp4`
- `yard/`: `yard-<view>-<quality>-<before|after>.png`
- `detail-transitions/at-<distance>km.png`
- `canonical-view-set/`
- `capture-scripts/`: the throwaway harnesses used for the captures and timings
