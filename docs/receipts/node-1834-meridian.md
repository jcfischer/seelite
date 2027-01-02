# Meridian · node #1834

The approved study is [#1104](https://github.com/jcfischer/seelite/issues/1104) at ea24616f. [PR #1841](https://github.com/jcfischer/seelite/pull/1841) carries the production evidence and review record. The private flight and matched views stay outside Git in seelite-looks/1834. The principal approved the production views and requested at least one pair in every galaxy.

## Flight contract

A display technology level of at least 14 and population of at least 5.5 billion add one pair. If none qualify, the connected layout selects the highest display technology level, then the largest population, then the lowest system index. All originally eligible systems keep their pair. World 0x5ee11e now has ten hosts across its eight galaxies, including three new hosts. Seed 3 starts at the new host Dianeres (galaxy 0, system 24). The flight fixture is seed 5, galaxy 0, system 95 (Tibima).

Each 30 km drum rotates at 0.057174 rad/s around its own longitudinal axis, giving 1 g at 3 km. Signs oppose each other. The two axes are 10 km apart and share a circular orbit at twice the primary planet's radius. The original stations retain their draws and orbits. The 5 km offsets are constant in the system frame, so the two slots share a velocity and fixed orientation. Layer selection uses the common midpoint. Detail selection uses distance to the individual port.

Use the open space between the cities to line up on either forward slot. The two aft hubs are closed. Both forward bays use the trade aperture, clearance and approach rules. Each destination owns its own market and half of the fixed bridges. The computer plans against both collision proxies. Contact belongs to the struck port. The conservative shell covers the rotating silhouette at every phase. Radial tests at half-degree intervals bound it between 3.0499 and 3.077 km. The hub proxy is cut around the standard trade interior and lane. Local traffic, staged large ships and inter-system haulers keep their original destinations.

Generator 12 appends distinct carriers. Tests check pre-existing market identities and migration from generator 11. Older postcard recipes omit the new stations. The drums add no download, boot dependency or queue job. Standard bay fittings still follow the existing interior refresh. Each procedural assembly owns its geometry and texture handles and follows normal station teardown. The pair shares drum, glazing and hub sources within each system. A later installation of the authored trade model cannot replace a Meridian hub.

## Verification

The focused tests cover placement, scale, contact normals, proxy containment, computer obstacles, swept hull impacts, free passage, markets, traffic and migration. The cruise fixture exercises 522 legs including 106 new approaches. Formatting, lint, comment checks, wiring and build ran locally. Probe selection includes all 152 scripts because sim.ts is shared. The full browser run belongs to the daily job. Exact-head smoke, CI, Sage dispositions and any subsequent changes are recorded on the PR.

A sweep of seeds 0–127 across all eight galaxies generated the actual station lists of 262,144 systems. The 411 qualifying hosts stayed put. Each of 683 previously empty galaxies gained exactly one host. Of 1,024 galaxies, 965 had one pair, 48 had two and 11 had three. The lowest observed host technology level was 12 and the lowest population 5.0 billion. The guarantee follows from the nonempty 256-system layout and deterministic ranking, independent of the sample.

On 1f95c4ad a hardware Chromium flight checked the new host Dianeres. Both halves changed render layers together. At 01 the manual approach reached the plane in 14.0 s. At 02 the computer started 4.8 km off-axis and 3.2 km ahead of the plane and reached it in 67.2 s. Both received clearance, completed docking, launched and returned to flight with zero impacts. Four stills and the recorded flight results are in the private fallback directory.

## Production measurements

On c1232f97 the private comparison page embeds four paired stills and 480 H.264 frames from the Vite production preview. The camera tracks through four views at 24 frames per second. The cockpit is hidden for the film and visible for timing. The built game on Apple M5 Pro, Chromium ANGLE Metal, 1440 × 810, showed both halves in far → near → near → far → near together across the hysteresis band. The slots stayed at zero phase while the drums advanced in opposite directions.

The following figures come from the settled game, clock held, in the GPU queue. Each view used two passes in reverse order of four variants. The variants were normal rendering, hidden pair, forced full detail with both bays enabled, and drums with fixed hubs but no aperture groups. Each pass warmed four frames, timed 18 consecutive draws with a GPU readback at the end, then timed 12 individual draws with a readback each. Renderer counters include every pass. The table gives extra calls and triangles against hidden, and whole-scene median and p95 elapsed milliseconds for the individual draws. This short sample includes readback overhead and excludes simulation.

| Camera | Extra calls | Extra triangles | High ms | Low ms |
| --- | ---: | ---: | ---: | ---: |
| 300 km from midpoint | 10 | 9,824 | 1.9 / 2.1 | 1.9 / 2.1 |
| 30 km along axis, 3 km up | 98 | 109,172 | 2.6 / 3.4 | 2.4 / 3.1 |
| 2 km from 01, slightly off axis | 348 | 2,342,598 | 4.5 / 5.0 | 4.7 / 5.3 |

At 30 km the forced full pair added 753 calls and 4,347,076 triangles. The two fitted bays were the main cost. Keep the aperture lights to 100 km but only draw the interior within 4 km of its own hub. Batch the drums and bridges by material and moving frame. Their 26 calls at 30 km exclude the two aperture groups. The study's 2,138 calls came from a different scene. Reduce drum detail beyond 180 km on high and 100 km on low. At 300 km the forced full pair added 40 visible calls with the existing interior detail rules still in effect.

A recessed front wall and a range-dependent shade inside each slot ease the transition between 2 and 4 km. At the threshold with the camera fixed on 01, switching the interior on and off changed no colour channel by more than 4/255 at either quality. The cue lights remain visible.

The two assemblies use five texture sources. Both draw from the same 1024 × 256 plates, 1536 × 2048 skin and 1536 × 2048 glazing. Each numbered cap has its own 1024 × 1024 map. The two sets of independently disposable handles share the common sources. Four synchronous production rebuilds of Tibima with assets already loaded took 121.3–134.9 ms. The two body iterations including fitted bays accounted for 113.0–119.2 ms. This excludes first GPU upload. Construction runs at boot, in the dark jump cut or on an explicit reset across systems. A slow entry can lengthen that pause.

At 8abf877c the normal docking path granted clearance at 01 manually and 02 with the computer from 4.8 km sideways and 3.2 km ahead of the plane. Arrival took 14.0 and 67.2 seconds respectively with zero impacts. The subsequent rendering changes leave docking logic untouched.
