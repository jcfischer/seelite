# Node #1680. The Bastion from the cockpit

The principal approved the changelog sentence on 30 December 2026.
The principal also approved the in-game look in the matched flight captures
(`cp-bastion-scale`), including the close-camera limit. Studio and flight captures
stay outside the repository.

## What changes

The 406.8 m carrier has a marked deck and five service sections on each
flank. Its pressure locks and pipework use the same fittings as the Rampart.
The hull's authored frame holds them still while the habitat runs at 2.5 rpm.
Only the carrier at a trade station has a secured Lance, a technician on a
tether at lock B03 and a passing Mite. They leave at 3 km. They use the
existing station display pool and create no traffic contacts.

The meshes are drawn in the authored frame's metres. The fitting kit excludes
them from hull measurement and raycasting. Collision primitives, docking,
saves and the hull roster are unchanged. No asset was re-exported or added.
The existing model queue still owns loading, retry and system changes. Before
the carrier installs the procedural hull remains. The crew waits for its
frame and the deck waits independently for the Lance. The parked ship reuses
the three authored levels without drives or a separate flight actor.

## Geometry and detail

The shipping GLBs in `src/models` and their SHA-256 checksums are unchanged.

| File | Bytes | SHA-256 |
| --- | ---: | --- |
| bastion-carrier.glb | 21,950,512 | ca747b400f84bf0e3f040c6d136ffd20373d13e41931faae7407ccd573056a0a |
| lance-interceptor.glb | 11,081,992 | 42c0a5007d46bdd211b762a266e3dd060f9e8091458243c008d365dee5b07686 |

The fixed fittings add 26,048 triangles to every hull level. Full detail
adds 93,908 for the approach fittings inside 2.5 km and 46,524 inside 700 m
on High. The station limits full detail to 1 km and switches to outline beyond
8 km. The parked Lance uses 587,810 triangles inside 220 m, 95,784 to 850 m
and 10,242 farther out. Distance gates on the fittings and Lance have 8%
hysteresis. Distances for the Lance are measured from the Lance itself.

The loader-backed tests compare the fittings' and ring's axial extents at all
three levels. Rotation about that axis leaves a gap for a complete turn.
The Mite clears the flank and technician at 97 samples, 0.25 seconds apart.
Two upward rays at the centre of the cradles locate the Lance's underside at
44.60 m and 53.26 m, with less than 0.22 m of overlap at each seat. Those
rays check the supports, not every point on the hull.

## Production measurements

I compared `ee67154d` and `b1cb8464` in separate Vite production builds.
Both ran on Apple M5 Pro, ANGLE Metal, 1920×1080, seed 42, system 8 at the
trade station. Each steady sample held the scene, restored the marked
cockpit pose and rendered 80 frames after warm-up. The quality order was
reversed between builds. These are whole frames with the game's own loop
and the measurement redraw. Submitted work is from one redraw, all passes.
The local capture and probe lock excluded other browser suites.

With vsync, median frame intervals stayed at 16.7 ms across the pass.
At B03 the 95th percentile went from 18.2 to 17.9 ms on High, and 18.4 to
18.2 ms on Low. Below are the separate uncapped runs, in milliseconds.
The station faces the camera in the two busy views. One sample per arm is
noisy, especially in the tail.

| View | Quality | Median before → after | p95 before → after | Extra calls | Extra triangles |
| --- | --- | ---: | ---: | ---: | ---: |
| Busy, 2 km | High | 10.0 → 10.2 | 11.4 → 12.2 | 14 | 52,350 |
| Busy, 2 km | Low | 7.2 → 9.8 | 12.8 → 13.8 | 14 | 52,350 |
| Busy, close | High | 9.9 → 11.0 | 13.2 → 16.4 | 28 | 278,324 |
| Busy, close | Low | 7.3 → 9.9 | 9.7 → 13.3 | 26 | 231,800 |
| Flank | High | 4.1 → 4.9 | 7.4 → 8.2 | 28 | 770,350 |
| Flank | Low | 3.1 → 4.9 | 4.1 → 6.8 | 26 | 723,826 |
| Deck | High | 5.8 → 6.7 | 11.7 → 12.8 | 28 | 770,350 |
| Deck | Low | 6.5 → 5.5 | 10.8 → 11.0 | 26 | 723,826 |

The parked Lance accounts for most of the close cost. It changes level at
its own distance, so the full model leaves the draw well before the carrier's.
A Low pass keeps the Lance and all the deck lighting.

Ordinary cold boot, separately from full-model captures, reached the first
game frame at 1.59 s before and 1.58 s after. The carrier downloaded in
43 and 161 ms over loopback, respectively. From response end to the existing
model-installed callback took 5.72 and 4.90 s including decode, preparation
and frame yields. During the request through installation the largest frame
interval was 317 and 252 ms respectively (p95 167 and 101 ms). The timing
includes concurrent game work and cannot isolate the decoder. Cold stalls
remain. The two emitted builds passed the 25 MiB per-file guard.

## Flight checks and limits

The matched 24-second cockpit passes advance the game clock at 24 frames per
second. The pilot follows a scripted path relative to the parked carrier,
from 2 km past lock B03 at 14 seconds to the habitat. The first 95 pairs
of successive frames showed no isolated broad flash. Mean absolute luma
difference in a 650×300 centre crop peaked at 5.98 before and 6.51 after
on the last pair, when the ship filled the most pixels. This check would
miss local shimmer. The tests also exercise Low, both station overrides,
the stand-in swap and the full habitat turn.

The B03 inspection puts the eye about 20.1 m from the lock. Flying closer
is possible. At 10.6 m from the lock the normal 10 m near plane cut through
the technician. The camera and collision boundary are unchanged. The
[previous docking tests](node-1712-solid-staged-ships.md) explain why the
parked trade carrier still has no solid boundary.

## Canonical views and review

Both builds yielded 126 of 128 views. The crowded and isolated Galaxy Map
rows lost their labels after the shutter in independent attempts on
`ee67154d` and `3a70ca3d`, on systems 137 and 24 respectively. A separate
headed retry with an offset window and slower actions also lost the crowded
label. Both rows are marked as failures in the private comparison.

The first review moved the bay positions, service placements and deck centre
into records. I compared the resulting geometry with the captured code.
Names, world matrices, geometry attributes and indices hashed identically
for the full fixed fitting groups and the two parked service groups on the
Bastion and Rampart at 210 m, High, six seconds. The comparison includes the
parked Lance and its cradles. The same distance bands still select the
authored levels on both qualities.
