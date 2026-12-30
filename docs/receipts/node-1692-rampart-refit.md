# Node #1692 · The Rampart in refit

## Production contract

The 26 December Yard 12 study supplied the appearance. The berth is still
[the shipyard's own](node-1678-megaship-in-the-yard.md). Its fixed cladding
carries the refit supplies, task lamps and amber beacons. The ship carries the
crew and the opening. Only a serviced, authored Rampart gets the cut through
the armour. The opening is visual. The [existing solid](node-1712-solid-staged-ships.md)
still spans it. The pilot cannot enter the bay.

The existing [armour fittings](node-1688-rampart-scale.md) supply the worn
finish and EVA gear. No additional asset, request, light source or animation
is needed. The shared model geometry and the source materials stay intact.
Per-level materials discard the same box in colour and shadow. Each ship's
copy for the yard's baked lighting keeps the shader hook and program key.

The yard shows an open section. The seated state in the captures sets
`refit-panel.visible` on the same production mesh. The crane and timing
belong to #1693. A procedural station still stages no megaship. A procedural
ship acquires its bay when the authored frame arrives. The bay stays through
every hull level. The two inspection technicians leave at 3 km with the
other service crew. The rotating habitat is separate.

## Handoff for #1693

Use `REFIT` in `src/refit-bay.ts`. Coordinates are metres relative to
`dreadnought-hull-frame`. Positive X points out of the opening.

- `refit-bay/refit-panel` is centred at (49, 20, 62) when seated. The visible
  aperture is 26 m in Z and 18 m in Y. The cover measures 25.1 by 17.3 m.
  Its rear face lands on the retaining rails at X = 48.285 m.
- Move the panel centre from (67, 20, 62) along negative X. The tested panel
  envelope covers X = 48.2 to 69.2 m, Y = 11.35 to 28.65 m and Z = 49.45 to
  74.55 m. A larger tool or a longer stroke needs its own clearance check.
- All four pickup centres are relative to the panel origin. X is 1.97 m,
  Y is ±4.17 m and Z is ±7.57 m. The seam in the hull frame runs from
  (49.65, 13.2, 49.41) to (49.65, 21, 49.41). The crew stays outside a
  one-metre margin around it.

## Verification

The production build at `6da581fb` passed the 25 MiB per-file limit.
The existing Rampart GLB is 20,167,256 bytes, SHA-256
`8dc04e9da656e17d1d3e8c406764fead88453bd3d8c387dcf42591285fcced57`.
The study and private previews stay outside the repository.

A headless count of the new batches gives 12,324 triangles for the opening,
13,700 for the inspection team and 544 for the rack. The optional cover adds
6,690. At `6da581fb` the first refit construction took 12.2 ms in one Bun sample,
separate from browser frame times. After review, the hull installer builds
the four batches of work in slices before publishing the authored hull.
Cloning the prepared refit for its first service instance took 0.04 ms in
one Bun sample. This moves the construction cost out of the service callback.

The seven affected test files passed 88 tests at `6da581fb`. The Rampart
tests check the approach against the bay's triangle surfaces, the crew against
the panel and seam, and axial separation from the habitat through its turn.
The shipyard tests sample the seated ship and travel envelope against the
drawn yard, its proxy, the drum and the tender in all three forms. They also
check the traffic and docking routes. Surface sampling is not a continuous
collision proof.

### Busy yard in production

Seed 42, system 8, Foundry Hangar. Apple M5 Pro, ANGLE Metal, headed
Chromium at 1920 × 1080, frame cap and vsync disabled. The hardware lock
excluded other probes, review and captures. The clock and pose were fixed.
Each cell gives calls / triangles / median ms / 95th percentile ms over
80 requestAnimationFrame intervals after ten warm-up frames. The approach
includes more of the yard than the two close views.

| Quality and view | Intact, 3fa11ea5 | Open, 6da581fb | Seated, 6da581fb |
| --- | --- | --- | --- |
| high approach | 663 / 6,987,350 / 6.4 / 17.3 | 670 / 7,013,918 / 8.3 / 19.2 | 672 / 7,020,608 / 7.7 / 26.9 |
| high section | 205 / 4,103,386 / 7.0 / 14.3 | 209 / 4,129,410 / 7.5 / 15.0 | 211 / 4,136,100 / 8.0 / 15.4 |
| high crew | 194 / 4,068,726 / 6.2 / 13.4 | 198 / 4,094,750 / 7.1 / 14.0 | 199 / 4,101,394 / 7.7 / 14.7 |
| low approach | 611 / 6,627,617 / 6.4 / 13.2 | 618 / 6,654,185 / 6.3 / 13.0 | 620 / 6,660,875 / 7.4 / 14.1 |
| low section | 153 / 3,743,653 / 5.2 / 9.8 | 157 / 3,769,677 / 5.5 / 10.0 | 159 / 3,776,367 / 5.9 / 11.4 |
| low crew | 142 / 3,708,993 / 5.3 / 7.1 | 146 / 3,735,017 / 5.3 / 7.7 | 147 / 3,741,661 / 5.9 / 8.9 |

The open section cost four calls and 26,024 triangles up close. With the
rack also visible the difference was seven calls and 26,568 triangles.
High quality showed a slower approach in this run. Its seated 95th percentile
reached 26.9 ms. One sample cannot isolate the cause or establish a worst case.

Matched cockpit captures also cover the Gantry Works in system 7 and
Crescent Slipway in system 1. A rolled view brings both workers into the
windscreen. The pull request lists the private captures and tracks review,
the canonical sheet, smoke checks and the principal's decisions.
