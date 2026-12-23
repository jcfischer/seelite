# Field geology, node 1555

The six designs accepted on local study commit 0b9138d7 (node 1550) supply
six carbonaceous, five stony and five metallic forms. The field seed chooses
a dominant geology with equal weight among the three. Within a field the
probabilities for carbonaceous, stony and metallic respectively are 85/13/2,
15/80/5 or 5/20/75 percent. The two existing survey rolls provide the rank
via the cumulative distribution of their sum. The appearance is a clue.
A survey still identifies the ore, grade and reserves.

## Compatibility

In galaxy zero at seed 0x5ee11e there are 133 fields and 68,504 rocks.
For each rock in generator order I hashed the JSON pair of fieldFingerprintRow
and rockContents using SHA-256. The original and new results both gave
d6795359999fe708ba74c41a1fa76d849be897dbd426552506150ca8406241c0.
Nothing moved, resized or changed slot. The visual and contact surfaces did
change. Rich grades in the three groups were 1,878 of 22,784, 3,086 of
23,869 and 4,409 of 21,851 respectively.

## Export and fit

Run `node spikes/rock-families/export.mjs` with the existing asset in place
to reuse its albedo, then `bun scripts/generate-rock-heightfields.ts`.
The new 11,737,908-byte GLB replaces 19,567,976 bytes. The 786,480-byte
heightfield records SHA-256
461b418938b66491eaada885a3e92e86e1fbb6fc94a9486cc14f4c01d592a735.
The loader still shares one material and one geometry set, now with one
texture. The fallback and asynchronous installation policy are unchanged.

Each mesh starts in the unit sphere. Simplification targets 8,200, 1,890 and
450 triangles. The last two levels use factors 0.981 and 0.926 to keep
triangles bridging depressions within the collision fit budget. At the
normal high detail thresholds these reductions are under one pixel of radius.
The existing sampled tests over the exported geometry measured 0.0245 radii
maximum empty space for both the radial field and the swept pieces, maximum
inflation 1.0058 and outside p99 below 0.016 radii for every form.

## Flight cost

I ran `scripts/measure-asteroid-field-cost.mjs` with OCCLUSION=actual,
high and low, 12 shuffled blocks of 120 frames per arm, system 173,
1440×900 at device scale 2, Apple M5 Pro, ANGLE Metal. Each value is
the median frame cost in milliseconds above hiding the field in that run.
The base game used the unmodified game sources on the study branch.
The integrated run was ae75e7d9. Later review edits retain the same asset.

| View | Original high | New high | Original low | New low |
| --- | ---: | ---: | ---: | ---: |
| Close | 0.512 | 0.724 | 0.372 | 0.544 |
| Inside | 0.512 | 0.168 | 0.294 | 0.120 |
| Edge | 0.580 | 0.158 | 0.242 | 0.178 |
| Far | 0.377 | 0.166 | 0.160 | 0.150 |

The close view submitted 70,136 triangles in four calls on high and 36,916 in
three on low. The low close result exceeds 0.4 ms and falls within the
[existing close-only allowance](node-968-asteroid-field-render.md).
The measurements are separate runs on a shared host. Differences elsewhere
overlap with timing noise. Cold installation measured a longest interval
of 48.3 ms before the swap and 30.3 ms on the swap frame.

The principal approved the in-game visuals on 2026-12-22. The comparison
covered six matched views each of a charted field and a rare field on
ffe785a1. The hardware smoke probes passed 3/3 and the asteroid field
probe passed 22/22 checks.
