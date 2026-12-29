# Node #1680. The Bastion from the cockpit

The principal's in-game appearance verdict on `cp-bastion-scale` and the
changelog sentence are pending. The private Studio study and flight captures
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
