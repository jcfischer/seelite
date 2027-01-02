# Meridian · node #1834

The approved study is [#1104](https://github.com/jcfischer/seelite/issues/1104) at ea24616f. [PR #1841](https://github.com/jcfischer/seelite/pull/1841) carries the production evidence and review record. The private flight and matched views stay outside Git in seelite-looks/1834. Appearance sign-off belongs to the principal.

## Flight contract

A display technology level of at least 14 and population of at least 5.5 billion add one pair. World 0x5ee11e has seven hosts across its eight galaxies. The flight fixture is seed 5, galaxy 0, system 95 (Tibima).

Each 30 km drum rotates at 0.057174 rad/s around its own longitudinal axis, giving 1 g at 3 km. Signs oppose each other. The two axes are 10 km apart and share a circular orbit at twice the primary planet's radius. The original stations retain their draws and orbits. The 5 km offsets are constant in the system frame, so the two slots share a velocity and fixed orientation. Layer selection uses the common midpoint. Detail selection uses distance to the individual port.

Use the open space between the cities to line up on either forward slot. The two aft hubs are closed. Both forward bays use the trade aperture, clearance and approach rules. Each destination owns its own market and half of the fixed bridges. The computer plans against both collision proxies. Contact belongs to the struck port. The conservative shell covers the rotating silhouette at every phase. Radial tests at half-degree intervals bound it between 3.0499 and 3.077 km. The hub proxy is cut around the standard trade interior and lane. Local traffic, staged large ships and inter-system haulers keep their original destinations.

Generator 12 appends distinct carriers. Tests check pre-existing market identities and migration from generator 11. Older postcard recipes omit the new stations. The drums add no download, boot dependency or queue job. Standard bay fittings still follow the existing interior refresh. Each procedural assembly owns its geometry and texture handles, sharing the drum, glazing and hub sources for one system and follows normal station teardown. A later installation of the authored trade model cannot replace a Meridian hub.

## Verification

On 806eef03, 460 tests across 16 changed files cover placement, scale, contact normals, proxy containment, computer obstacles, swept hull impacts, free passage, markets, traffic and migration. The cruise fixture exercises 482 legs including 66 new approaches. Formatting, lint, comment checks, wiring and build ran locally. Probe selection includes all 152 scripts because sim.ts is shared. The full browser run belongs to the daily job. Exact-head smoke, CI, Sage dispositions and any subsequent changes are recorded on the PR.

## Production measurements

On 3dd79fd6 the private comparison page embeds four paired stills and 480 H.264 frames from the Vite production preview. The camera tracks through four views at 24 frames per second. The cockpit is hidden for the film and visible for timing. The built game on Apple M5 Pro, Chromium ANGLE Metal, 1440 × 810, showed both halves in far → near → near → far → near together across the hysteresis band. The slots stayed at zero phase while the drums advanced in opposite directions.

The following figures come from the settled game, clock held, in the GPU queue. Each view used two passes in reverse order of four variants. The variants were normal rendering, hidden pair, forced full detail with both bays enabled, and drums with fixed hubs but no aperture groups. Each pass warmed four frames, timed 18 consecutive draws with a GPU readback at the end, then timed 12 individual draws with a readback each. Renderer counters include every pass. The table gives extra calls and triangles against hidden, and whole-scene median and p95 elapsed milliseconds for the individual draws. This short sample includes readback overhead and excludes simulation.

| Camera | Extra calls | Extra triangles | High ms | Low ms |
| --- | ---: | ---: | ---: | ---: |
| 300 km from midpoint | 10 | 9,824 | 1.7 / 1.9 | 1.4 / 1.6 |
| 30 km along axis, 3 km up | 96 | 109,168 | 3.3 / 3.6 | 2.4 / 2.9 |
| 2 km from 01, slightly off axis | 347 | 2,342,596 | 4.6 / 5.0 | 3.8 / 4.5 |

At 30 km the forced full pair added 751 calls and 4,347,072 triangles. The two fitted bays were the main cost. Keep the aperture lights to 100 km but only draw the interior within 4 km of its own hub. Batch the drums and bridges by material and moving frame. Their 26 calls at 30 km exclude the two aperture groups. The study's 2,138 calls came from a different scene. Reduce drum detail beyond 180 km on high and 100 km on low. At 300 km the forced full pair added 38 visible calls with the existing interior detail rules still in effect.

The two procedural assemblies in an instrumented development game at 8abf877c took 63.6 ms to construct synchronously after boot, with 3,946,496 geometry bytes and two sets of four maps (1024 × 256, twice 1536 × 2048, 1024 × 1024). This excludes bay fittings and first GPU upload. Construction at entry remains a one-off cost. At that revision the normal docking path granted clearance at 01 manually and 02 with the computer from 4.8 km sideways and 3.2 km ahead of the plane. Arrival took 14.0 and 67.2 seconds respectively with zero impacts. The subsequent visual change hides bay contents at range and leaves the docking code untouched.
