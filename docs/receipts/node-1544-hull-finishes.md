# Courier and Longwall paint in flight

Node #1544 applies the exterior half of the approved #1541 study (local 4761c9c3). The palettes, surface factors, grain, band at z = 8 m and divider follow the study. As the Longwall's diagonal stripes shrink, the shader blends toward their mean coverage (0.5915) over a pixel footprint of 0.25 to 0.75 cycles. This keeps a distant stripe from flashing between bare metal and orange.

The fixed panels share model coordinates across material boundaries. The Longwall's feed and rotor use local coordinates away from the paint band. That keeps a stripe off moving tooling. Each role uses the existing materials shared across live copies and levels. The shader reads the mapped diffuse colour after sampling, leaving the wear and normal maps in place. Glass, lamps, service ochre, cockpit fittings and the cabin models keep their finishes.

The only overlap with #765 is the role markings. Registration, faction and procedural paint textures remain separate. This adds neither #764 baked occlusion nor #766 geometry-placed grime.

## Existing assets

No asset export, new request or geometry change. Boot, background installation and retry, jump, teardown, postcard readiness, collision and level selection use the same paths as the base. Both the player and Traffic build from the same templates. A procedural stand-in keeps its existing appearance until installation.

| Shipped GLB | SHA-256 |
| --- | --- |
| courier-hull | da5018a56d79e1e754a833dda7011e490ccdb1f4273cfbc09929871ee6a8a441 |
| longwall-miner | aeed9e3cad509ec732ce245a42e7931ab331a3ddecd0f4527164fba5a59ad188 |

## Production comparison

The film compares base 6b7a0797 and implementation 40889310. The timing run compares the same base with d09cd52e, which records shader patch results. The vertex and fragment sources, colours, roughness and metalness matched the film build exactly on both ships for all four paint families. Both runs used seed 47, 1440 × 900, DPR 1, Apple M5 Pro via ANGLE Metal. Each orbit uses the game's chase camera with the lens pitched down to centre the ship. The ship faces the same light with the clock held. Each clip spans 144 frames. The comparison is silent.

For each preset the camera held one oblique angle. Each of eleven 120-frame blocks ran between two GPU readbacks. The medians below describe these runs, with no concurrent browser suite. Base ran first. These are wall times for whole frames, so the differences do not isolate the shader.

| Ship | Preset | Calls | Triangles | Before ms/frame | After ms/frame |
| --- | --- | ---: | ---: | ---: | ---: |
| courier | high | 60 | 355546 | 0.628 | 0.615 |
| courier | low | 46 | 355521 | 0.407 | 0.516 |
| miner | high | 130 | 285300 | 0.712 | 0.840 |
| miner | low | 116 | 285275 | 0.584 | 0.667 |

Each row had the same calls and triangles before and after. The figures cover open space with no nearby station. No change to traffic density, shadow or occlusion policy was measured.

For a separate inspection, I held the camera close and changed the apparent-radius input to the game's level selector. I checked which model was visible and captured all three levels for each ship and quality. On the full and reduced hulls the band lines up across panel joins. The outline drops most panels, leaving the marking on the remaining structure. These enlarged outlines show where paint lands, not how much a pilot can read at 400 radii.

## Delivery

117 focused tests passed in eight files. They cover both shipped templates and their shared materials, unpainted glass and lamps, shininess, drill motion, detail levels and install failure. The production build, deployment size check, formatting, lint, comment checks and launcher wiring passed.

The principal approved the changelog sentence on 2026-12-31. [PR #1789](https://github.com/jcfischer/seelite/pull/1789) tracks the private review paths, visual verdict, Sage rounds, CI and selected hardware probes against the latest head. The daily run covers the full suite.
