# Coriolis plant bays, node #1543

The approved Both study from #1540 (local commit dcbd3245) puts a frame around the radiator cassettes and a bridge across the service pipes on each of eight triangular bays. The approved revision at f00989f9 adds the four batches to the trade/a exterior after computing the navigation mounts. The beams turn with the station. Their coordinates are metres in the original model frame, with +Z towards the slot. The existing exterior converts them to kilometres. The slot, lights, weathered entrance and interior stay in place.

The principal chose 95 cm square main beams, then the revised inspection bridge. Each 19 m deep truss uses 50 cm posts and 35 cm diagonals. Lateral braces tie the top chords into separate hull seats. The pipe span is 236 m long. A parked sensor carriage sits on two 16 cm rails with end stops and short triangular brackets. It adds no animation. The study checks geometric fit. Load capacity remains untested.

## Geometry and loading

The installation uses the existing four finishes, including the 22 m texture repeat, paint lift, bump and per-station planetshine. The builder retains the shared geometry across system changes. The supports draw at full detail on both quality presets. They need no additional download, decoder, late installation or new fallback. The game and postcards use the same station builder.

| Existing asset | Bytes | SHA-256 |
| --- | ---: | --- |
| coriolis.glb | 4,126,552 | e220ff240675f202642f9a71e2e9674a5f458bc94a88eb143c1da4bda8e9fdd1 |
| coriolis-detail.glb | 9,715,144 | 1664ca895cbd5a993cbabb09983560e05d6ecbd0dcc9ae9e3be2d5e3f51e7473 |

The production build passed its 25 MiB check. No model was re-exported. I compared the approved inspection study with the installed geometry. All four batches matched the study’s index, position, normal and UV values. The regression test pins the positions of 1,760 parts by finish to the nearest millimetre. It checks the oriented boxes against triangles from both shipped models. Only the 288 mounting plates intersect the station. Following box intersections from those plates reaches every part. The earlier 95 cm candidate had 24 main chords and 16 diagonals intersecting existing surfaces. The revision shortens the ends that crossed the machinery.

The existing collision boxes miss parts of the frame edges. Sixteen boxes turn with the frame to cover them. The revised pipe span fits the existing solid on both sides, so the four additional aft boxes from the first study are gone. The trade/a solid goes from 41 to 57 primitives. Its minimum extent remains 32 m. The docking computer's cylinder still spans −453 to +460 m with a radius of 619.93 m. The supports remain outside a 140 m radius around the slot axis.

The new test transforms the installed beam corners into the spinner's kilometre frame. It divides each beam lengthwise as needed and checks that the union of axis-aligned collision boxes contains every resulting bounding box, with 0.01 mm allowance for arithmetic. This tests the whole volume. The existing wider tolerance for other station surfaces stays unchanged. The route and collision tests cover approach, docking, launch, moving starts and changes in frame rate.

## Flight checks

On 2026-12-31 I ran the production bundle on the Apple M5 Pro via Chromium and ANGLE Metal. The one-minute load average was 4.11 at start and 6.84 at end on 18 cores. I held the clock, cleared traffic and placed the cockpit at Esisatma (seed 42, system 4), 1440 × 900 with a 60° field of view. I waited for the model catalog and late detail. The paired views use the same camera and scene with the four batches hidden, then shown. They isolate the visual addition. The collision update stays active throughout. The flybys move the camera through the flight scene and use the same 0.16 s opening trim and 11.76 s cut on all four movies.

The supports remained visible on the way out through 41 silhouette radii, disappeared at 43, stayed hidden at 430, 390 and 41 on return and reappeared at 39. Both presets matched the requested positions within 10 m and 0.001° of the axis. A separate live simulation approach from behind a frame corner at 0.25 km/s registered a station impact on tick 3 on each preset, with no ghost step.

Each of five paired blocks reversed the preceding block’s order. The table shows milliseconds per render for 60 renders between WebGL readbacks after 12 warmup frames, as median (range). Calls and triangles come from a separate whole render in each block. Camera coordinates matched within every pair. No WebGL, shader or page errors were reported.

| Preset and view | Hidden | Shown | Calls | Triangles |
| --- | --- | --- | --- | --- |
| High, bay | 2.033 (1.898–2.142) | 2.115 (1.923–2.220) | 520 → 524 | 3,357,448 → 3,378,568 |
| High, slot | 2.023 (1.688–2.178) | 2.060 (1.932–2.112) | 540 → 544 | 3,396,844 → 3,417,964 |
| Low, bay | 1.517 (1.432–1.692) | 1.595 (1.492–1.710) | 470 → 474 | 3,057,699 → 3,078,819 |
| Low, slot | 1.697 (1.463–1.908) | 1.602 (1.440–1.985) | 490 → 494 | 3,097,095 → 3,118,215 |

Every pair added four calls and 21,120 triangles. The batches cast and receive shadows. The measurements include the renderer's normal passes and do not isolate shadow updates or measure cold construction. The timing ranges overlap and the limiter is unknown, so the timing comparison is inconclusive.

## Review

PR #1783 lists the private captures and the current gate results. The principal selected the revised inspection bridge and approved the changelog sentence. The first CI run exposed an unchecked malformed proxy entry. The regression now exercises the resolver on the entire spinning solid. The focused comparisons replace full view sets for this node. The daily run on main independently reported a two-pixel mouth flicker before this integration, also red on the daily rerun. This work does not address it.
