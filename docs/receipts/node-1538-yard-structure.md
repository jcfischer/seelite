# Foundry roof bridges and Slipway outer arc: node #1538

## Current result

The production builders add the approved Foundry roof bridges and Slipway outer arc from study `88eb0b3746a5ab7ea16380cebdecc6f8c0aeef9e`. The historical worktree is absent; the study was read from that commit in `/Users/fischer/work/cyphr/spark/seelite` without changing its checkout. A direct comparison found identical endpoints, widths and finishes for all 408 Foundry and 370 Slipway members, with zero endpoint difference.

The existing GLBs, work-light maps, work-light probe grids, access spines, drum, navigation fixtures and planetary lighting remain in place. New members use four material batches per yard, as in the approved study, and metric UVs at its 22 m tile scale. Like the Gantry integration, the addition happens before the template is shared and split into static yard and spinning drum. The original baked map stays on the original surfaces; new members have no invented bake coordinates. Steel members receive the existing station finish and planet-light binding. Ochre stays the existing service finish, which `bindStationSteel` deliberately excludes from its steel recolouring and planet-light patch; it still receives the normal PBR key and environment lighting, like the original ochre fittings. The lighting test consequently expects the parent-light patch on the three steel finishes.

The change adds 4,896 Foundry triangles and 4,440 Slipway triangles on both quality presets. It changes no asset-loading or LOD policy. It adds no downloadable asset. Appearance approval for this production integration remains the principal's gate, `cp-seelite-structure-yards`; the worker does not supply that verdict.

## Geometry and collision contract

Study coordinates are metres in the original export frame. The builder's marker-derived transform remains the rendering authority. Foundry's station frame translates by `(0, 370, aperturePlaneM − 715)`. Slipway rotates `(x, y, z)` to `(x, −z, y)`, then translates by `(0, −620, aperturePlaneM − 645)`. Loader-backed tests compare the analytic frame with the actual shipped export at every member endpoint, within 1 mm. Slipway's export has a small float32 rotation residual, below that bound.

Each square beam has one matching oriented box in the station's static frame. Rendering and collision share the member pose, while the frame check independently reads the shipped GLB marks. Tests use each installed mesh's actual world matrix, put every rendered corner inside its corresponding convex box within 1 mm, and compare both ends of all three box extents to the rendered corners. Convexity consequently holds the entire beam surface. All 778 boxes have conservative XY bounds outside the complete docking cylinder, including the bay behind the plane. No proxy fills a whole truss bay. The fitter excludes the analytic group so regenerating the unchanged GLB proxies cannot add it twice.

No flight collision solver, separation distance, contact tolerance, advancement target or iteration limit changes. The new widths exceed the existing 0.7 m minimum extent. A 200 m sweep at `MAX_DT` meets every one of the 778 new members with an impact before the end of the tick and no ghost. The existing all-form arrival, launch, aperture, restore and cruise checks exercise the complete station proxies.

Attachment checks seed members where their ends reach the shipped static yard's triangle surfaces, excluding the rotating drum, then traverse intersecting oriented member boxes. Both structures have no floating component. Gap checks preserve 16 m radius passages above and between the Foundry bridges and below Slipway's interrupted arc, while checking that nearby chords remain solid. The three named pressurised access meshes retain their original geometry in both yards. Slipway's pre-existing access spine still occupies the middle of the omitted arc at its own height; the usable path passes below it. Existing shipyard checks retain the 1.5 m vertex-coverage and 10 m empty-space limits and the swept docking opening.

## Asset preflight

Both source GLBs remain unchanged and decode through the production loader in geometry tests. They measure 8,242,988 bytes for Foundry and 5,416,520 bytes for Slipway. `npm run build` checks every emitted file against the existing 25 MiB deployment limit. The additive geometry is ordinary batched boxes; it introduces no compression or quantization step. Shared geometry and material ownership follows the existing builder, including per-station finish copies and repeated construction/disposal.

## Focused browser evidence

The repeatable instrument is `scripts/measure-yard-structure.mjs`. Build first, then run:

```sh
SEELITE_PROBE_RENDERER=hardware node scripts/measure-yard-structure.mjs
```

It serves the built Vite bundle, retains the tree identity guard and machine GPU lock, and fulfils the analytics script locally. World seed 42, systems 9 (Foundry) and 1 (Slipway), a 1440 × 900 viewport at device scale 1, and both quality presets identify the fixtures. Shown/hidden structure arms share one held world, camera and complete lighting path. These are two focused framings per fixture, not a full canonical view set.

The cost claim is incremental whole-render wall time for adding the members at those framings. Each arm has five shuffled blocks of 60 renders, with a 1 × 1 readback fence before and after the timed block. The instrument records submission time, draw calls, submitted triangles, WebGL errors and page errors. It does not treat an unqualified GPU timer as a measurement. Medians and ranges are retained in `measurement.json`. Motion recordings use a deterministic camera sweep with roll through a held world; they demonstrate rendered continuity, not flight physics, and their cadence includes recording overhead. Gameplay clearance rests on the collision and docking tests.

The first browser attempt stopped before boot on the session sandbox's macOS IPC denial. It produced no browser evidence. The next acquisition observes the principal's ten-minute gap after releasing the GPU lock.

Measured results and full capture paths are recorded below after the focused run.

## Delivery checks and review

The targeted shipyard, Gantry, station-proxy and collision-stations checks pass. The new structure tests cover attachment, frames, UV scale, lighting preservation, surface containment, gaps and all-member sweeps. Typecheck, formatting, script lint, comment lint and build pass during implementation. Final full host tests and changed mutation checks are recorded at delivery.

A read-only second opinion found no runtime rotation, scale, collision-tolerance or resource-ownership defect. Its evidence findings were addressed by using the built bundle for timing and by separating visual camera motion from the gameplay clearance claim. Supervisor Sage review, the final PR browser gate and the principal's look verdict remain merge gates. No full probe suite or full view set was run.
