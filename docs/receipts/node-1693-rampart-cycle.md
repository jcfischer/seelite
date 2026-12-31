# Rampart armour replacement in flight

## What the pilot sees

Node #1693 builds on the [open bay](node-1692-rampart-refit.md) at 7058735f. The private Yard 12 study sets the order and scale of the work. Gantry Works, Foundry Hangar and Crescent Slipway retain their own supports, racks, lighting and existing Rampart berths. The portable crane clamps to the upper frame of the bay. The arm pedestal meets the structure below the inspection team.

On the first approach inside 3 km, the yard clock starts the job up to six seconds into its inspection. It keeps running as the pilot moves away or changes quality. The job stays finished in the current yard. A different yard seed or a clock rewind past the start can start a new job. No progress is saved.

The old work deck contributes to the existing collision fit and stays in place. Its separate demonstration job is gone. This repair is visual. The pilot still hits the same hull and cannot enter the cutaway. The equipment itself has no new collision shapes.

## Geometry and timing

The existing production loader installs the 20,167,256-byte Rampart GLB with SHA-256 `8dc04e9da656e17d1d3e8c406764fead88453bd3d8c387dcf42591285fcced57`. The change adds procedural parts and no asset, upload or network request. TypeScript and the 25 MiB per-file guard passed in `npm run build`. The stand-in has no detached repair. When the model arrives, the service group uses its fixed metre frame and all three levels retain the same panel. The machinery and individual workers follow the existing 3 km service cutoff. The local glow uses additive geometry, keeping the lighting program stable.

- Mite 03 spans 3.36 m. Its head and inspection line turn together. Each technician turns independently about the line through a grip and tether anchor.
- Builder 12 spans 6.72 m. Its two clamp arms carry a spreader with four grippers. The panel moves from Z 91 to 62 m at X 67 m. The hoist meets the upper edge at 14 s. Both move to X 49 m by 20 s. The shoe retracts and the spreader withdraws by 23 s.
- Two rigid 6.5 m links position the welder. Its tip follows X 49.65 m, Z 49.41 m from Y 13.2 to 21 m during seconds 24 through 29. The seam cools and the arm parks by 32 s.

The tests inspect the installed assembly at 1,921 poses over 32 seconds. They check movement, the socket and shoe contacts, arm reach, the order of release and welding, and separation from the crew, both drones and habitat. The yard tests transform a 3 m lattice covering the working envelope into each berth and check distance to the shipped mesh, solid proxies and rotating drum. These are sampled checks. The hull-fit tests still measure the static deck and hull at their original tolerances, excluding moving gear and the travelling panel.

## Production measurements

Baseline 7058735f and implementation 26d31dd6, Vite production preview, Chromium on Apple M5 Pro via ANGLE Metal. Seed 42, system 8, Foundry Hangar with the shipyard and its activity drawn at 1920 × 1080. The cockpit follows the station. Both runs wait for model settlement. Each row covers 80 uncapped frame intervals after ten warm-up frames. Counts are the last complete frame. The figures show before → after.

| Quality and view | Median ms | p95 ms | Draw calls | Triangles |
| --- | ---: | ---: | ---: | ---: |
| High approach | 8.5 → 8.6 | 18.6 → 19.4 | 677 → 681 | 7,487,660 → 7,487,474 |
| High handoff | 6.7 → 6.6 | 12.7 → 11.7 | 162 → 172 | 3,516,924 → 3,516,832 |
| High weld | 6.8 → 9.5 | 27.3 → 19.3 | 472 → 489 | 6,300,984 → 6,299,486 |
| Low approach | 7.0 → 6.2 | 13.9 → 13.6 | 625 → 629 | 7,127,927 → 7,127,741 |
| Low handoff | 4.8 → 4.1 | 8.2 → 6.2 | 110 → 120 | 3,157,191 → 3,157,099 |
| Low weld | 7.8 → 7.4 | 14.8 → 13.6 | 420 → 437 | 5,941,251 → 5,939,753 |

The high weld median rose by 2.7 ms on that run. Four additional runs per build alternating quality order gave medians of the run medians of 7.95 → 8.40 ms for high welding and 6.95 → 7.10 ms on low. Handoff measured 5.95 → 6.05 ms on high and 4.55 → 4.65 ms on low. These are frame intervals at the specified poses. They include game rendering and browser scheduling. The session-wide cold start p95 was 168.3 → 169.1 ms. The Rampart-specific install callback was missed, so no individual install cost is inferred.

## Delivery evidence

On 26d31dd6 the affected headless suite passed 109 tests in ten files. The local build, formatting, lint, comment and launcher checks passed. CI passed all four unit shards, four mutation checks, static and build checks. Selection listed 144 candidate browser probes. The PR reports the separate smoke gate, canonical captures, review and principal decisions.

The private comparison has 30 matched pairs across three yards. The uninterrupted Gantry Works cockpit recording uses the production build and a scripted co-moving camera, stepping game time at 24 frames per second. It covers all 32 seconds and two seconds of the completed repair. The first 216 frames show the scan. The arc runs for 120 frames. The cockpit frame partly crosses the job during the approach. Local paths are listed on PR #1772. No footage or review assets ship.
