# The game holds only the shipyard lightmaps its system needs

All three shipyard lightmaps were decoded and kept on the GPU for the whole
session, whichever yards the system had: 256 MB. Of the 256 systems of seed 47,
213 have no yard and the other 43 have one form each.

Evidence is in `seelite-looks/1804/`: the scripts, the logs `run1.log` to
`run4.log`, the frames in `out/` and the sheet `sheet-yards.png`.

## What changed

- A drawn yard holds a lease on its form's lightmap (`src/yard-lightmaps.ts`).
  `src/held-textures.ts` counts the leases, loads one lightmap at a time, and
  frees one when its last yard is gone.
- On a jump the old system gives up its leases at once, before the new system's
  lightmap is decoded. That includes a yard whose model is still being installed;
  this one case follows from the code and has no test of its own. A form that both systems have is kept.
- Until its lightmap is there, a yard draws with a black one of a single pixel.
  Its programs stay the same, so nothing compiles when the real one arrives.
- The encoded files, 4.7 MB together, are downloaded with the models and kept. A
  jump needs no download, and offline play keeps its lightmaps.
- No decoded copy waits for the renderer any more.
- A freed lightmap leaves the restore list of `src/gpu-sources.ts`.

## Graphics memory

WebKit on a Mac at an iPad Pro's size (2732 by 2048 pixels, quality high), in MB,
from the sizes the game asks for, as in `node-1793-lost-picture.md`. The home
system of seed 47 has one yard.

| | Start screen | Opening, first shot | Opening, docking | Docked |
| --- | --- | --- | --- | --- |
| Textures and targets, before | 306 | 315 | 441 | 628 |
| after | 306 | 314 | 442 | 458 |
| Depth and other buffers, before | 68 | 68 | 100 | 116 |
| after | 68 | 68 | 100 | 116 |
| Geometry, before | 27 | 27 | 126 | 172 |
| after | 27 | 27 | 128 | 173 |
| Decoded images also held, before | 12 | 12 | 54 | 76 |
| after | 76 | 18 | 54 | 76 |
| **Total, before** | 413 | 422 | 721 | 992 |
| **Total, after** | 477 | 427 | 724 | 823 |
| **Highest moment, before** | 476 | 486 | 722 | 1050 |
| **Highest moment, after** | 476 | 486 | 724 | 823 |

The start-screen row was read while the lightmap was still being uploaded, so its
decoded copy (64 MB) is counted. The highest moment there is the same as before.

The opening does not get smaller, because its system has a yard. In a system
without a yard the saving is the full 256 MB.

**Jumps.** Totals after each of five jumps, in MB, and the highest moment of each:

| Yard in the system | Before | Highest | After | Highest |
| --- | --- | --- | --- | --- |
| Start: b | 664 | 722 | 494 | 493 |
| a | 791 | 791 | 620 | 639 |
| none | 916 | 916 | 660 | 660 |
| b | 963 | 962 | 792 | 800 |
| c | 1049 | 1049 | 878 | 898 |
| a | 1121 | 1121 | 950 | 970 |

The lightmaps do not grow: 85 MB with a yard, none without. **The rest still
grows, in both builds,** mostly by one sky cube and its depth buffers (72 MB) per
jump, which three.js keeps until garbage collection. That is #1820. The counter
holds references, so it shows the worst case.

## Checks

- **`probe-yard-lightmaps`** jumps twice round a system without a yard and one of
  each form, and counts the lightmap-sized textures on the GPU. Main holds three at
  all times and failed four of its first six checks. This change passes those and a
  seventh, added in review: a jump between two systems with the same form loads
  nothing again.
- **A dead graphics process,** killed in WebKit at a yard after a jump: the yard's
  lightmap comes back (brightness 22.4 before, 22.6 after). A jump on to a system
  without a yard leaves none, and the next yard gets its own.
- **The look.** Each yard from one pose, lit, main against this change: mean
  difference 0.09 to 0.10 of 255, and 0.02 to 0.03 % of the pixels differ by more
  than 8. Two shots in one page are identical; two page loads of one build were
  not compared.
- **Before the lightmap is there** a yard is drawn without its work lights
  (middle column of the sheet). After a jump this lasts 1.6 s in Chrome and 2.5 to
  2.8 s in WebKit. The ship arrives 146 to 197 million km away, where a yard is far
  smaller than a pixel. A yard whose model arrives after the start appears only
  once it is lit, as before. A game saved docked at a yard keeps its loading line
  until the yard is lit, 2.5 s longer than before.
- **Frame times** in Chrome, a production build at 60 Hz, 12 jumps of 8 s on each
  build: 5 frames over 20 ms before, 6 after, none longer than 52 ms. The upload is
  128 strips, the longest 0.4 ms. In one of the eight jumps to a yard, a frame of
  33 ms fell at 2.2 s, about when the upload ends; its cause is not known.
