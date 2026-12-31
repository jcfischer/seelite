# Coriolis plant bays, node #1543

The approved Both study from #1540 (local commit dcbd3245) puts a frame around the radiator cassettes and a bridge across the service pipes on each of eight triangular bays. Integration c268c375 adds the four batches to the trade/a exterior after computing the navigation mounts. The beams turn with the station. Their coordinates are metres in the original model frame, with +Z towards the slot. The existing exterior converts them to kilometres. The slot, lights, weathered entrance and interior stay in place.

## Geometry and loading

The installation uses the existing four finishes, including the 22 m texture repeat, paint lift, bump and per-station planetshine. The builder retains the shared geometry across system changes. The supports draw at full detail on both quality presets. They need no additional download, decoder, late installation or new fallback. The game and postcards use the same station builder.

| Existing asset | Bytes | SHA-256 |
| --- | ---: | --- |
| coriolis.glb | 4,126,552 | e220ff240675f202642f9a71e2e9674a5f458bc94a88eb143c1da4bda8e9fdd1 |
| coriolis-detail.glb | 9,715,144 | 1664ca895cbd5a993cbabb09983560e05d6ecbd0dcc9ae9e3be2d5e3f51e7473 |

The production build passed its 25 MiB check. No model was re-exported. I compared the study viewer's Both output with the installed batches. All four index, position, normal and UV buffers matched byte for byte. The regression test pins the 976 members and their finishes. An inscribed sphere near each beam end tests contact with the decoded hull triangles. Following intersections between oriented beam boxes from those contacts reaches every beam.

The previous solid missed some corners by up to 9.78 m. The simulation now carries 16 boxes around the frame edges and four aft of the bridges. The existing collar and arms cover the other bridge ends. The trade/a solid goes from 41 to 61 primitives. Its minimum extent remains 32 m. The docking computer's cylinder still spans −453 to +460 m with a radius of 619.93 m. The supports remain outside a 140 m radius around the slot axis.

The new test transforms the installed beam corners into the spinner's kilometre frame. It divides each beam lengthwise as needed and checks that the union of axis-aligned collision boxes contains every resulting bounding box, with 0.01 mm allowance for arithmetic. This tests the whole volume. The existing wider tolerance for other station surfaces stays unchanged. The route and collision tests cover approach, docking, launch, moving starts and changes in frame rate.

## Flight checks

On 2026-12-31 I ran the production bundle on the Apple M5 Pro via Chromium and ANGLE Metal. The one-minute load average ranged from 3.26 at start to 4.51 at end on 18 cores. I held the clock, cleared traffic and placed the cockpit at Esisatma (seed 42, system 4), 1440 × 900 with a 60° field of view. I waited for the model catalog and late detail. The paired views use the same camera and scene with the four batches hidden, then shown. They isolate the visual addition. The collision update stays active throughout. The flybys move the camera through the flight scene and use the same 0.16 s opening trim on all four movies.

The supports remained visible on the way out through 41 silhouette radii, disappeared at 43, stayed hidden at 430, 390 and 41 on return and reappeared at 39. Both presets matched the requested positions within 10 m and 0.001° of the axis. A separate live simulation approach from behind the bridge at 0.25 km/s registered a station impact on tick three on each preset, with no ghost step.

Each of five paired blocks reversed the preceding block’s order. The table shows milliseconds per render for 60 renders between WebGL readbacks after 12 warmup frames, as median (range). Calls and triangles come from a separate whole render in each block. Camera coordinates matched within every pair. No WebGL, shader or page errors were reported.

| Preset and view | Hidden | Shown | Calls | Triangles |
| --- | --- | --- | --- | --- |
| High, bay | 1.897 (1.888–1.905) | 1.922 (1.903–1.945) | 520 → 524 | 3,357,448 → 3,369,160 |
| High, slot | 2.005 (1.663–2.563) | 2.152 (1.893–2.243) | 540 → 544 | 3,396,844 → 3,408,556 |
| Low, bay | 1.710 (1.352–1.998) | 1.700 (1.342–1.933) | 470 → 474 | 3,057,699 → 3,069,411 |
| Low, slot | 1.645 (1.433–1.852) | 1.603 (1.332–2.000) | 490 → 494 | 3,097,095 → 3,108,807 |

Every pair added four calls and 11,712 triangles. The batches cast and receive shadows. The measurements include the renderer's normal passes and do not isolate shadow updates or measure cold construction. The timing ranges overlap and the limiter is unknown, so the timing comparison is inconclusive.

## Review

PR #1783 lists the private captures, the production look decision when available, and the final CI, Sage and smoke results. The principal approved the changelog sentence. The first CI run exposed an unchecked malformed proxy entry. The test-only follow-up 028bad0f exercised the resolver on the whole spinning solid and passed all 12 CI checks. The focused comparisons replace full view sets for this node. The daily run on main independently reported a two-pixel mouth flicker before this integration, also red on the daily rerun. This work does not address it.
