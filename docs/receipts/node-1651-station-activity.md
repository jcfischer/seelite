# Station activity · #1651

## Current result

The flight changes through 3a23eed1 attach one bounded pool of display models to the nearest supported station within 16 km. It uses the station's phase-zero frame. No extra actor, berth, collision body, target, scanner return, market event or save field is allocated. No new model fetch, binary or boot dependency was introduced. The principal approved the in-game appearance shown in the twelve flight clips, including the visual-only traffic treatment, on 25 December 2026.

The second ruling on #1651 approves the exact changelog sentence at c1fdea7d on the same date.

> On approach, you can now see shuttles ferry passengers, tugs haul cargo and drones weld hulls in the shipyard.

Both rulings leave technical verification and the principal's merge decision separate.

The trade shift alternates every 300 game seconds when a parent exists. A positive decayed deficit of at least one unit thins the work schedule. A listed raider or active Traffic engagement substitutes the escorted freighter at trade stations. A surface stream represents the local end of the journey. It does not fly a simulated route to the planet.

## Geometry and assets

The procedural passenger and freight launches face +X. Their merged hull, lamp and beacon geometry measures 29.53 m and 27.48 m including collars. The work deck uses procedural 3.36 m and 6.72 m drones with articulated tools. The gantry is a supplemental external service frame beyond the declared station silhouette. The rack has two rows of four containers. The coupled length test measures 112.76 m through the authored tug. Local effects use emissive geometry and a translucent spill patch. The game hull builder supplies capitals, tugs, miners, escorts and freighters, including its late replacement path. The existing carrier, tug and dreadnought assets are 21,950,512, 15,293,768 and 20,167,256 bytes respectively.

The sampling check in `tests/station-activity.test.ts` projected 198,785 placements across the live form pools in 0.25 s increments. The full-detail visible mesh check applied instance and world transforms at 0, 1, 3, 5, 7.89, 9.6 and 99 seconds. The maximum observed yard reach was 281.1 m within 320 m. The tow was 94.8 m within 110 m. The activity filter keeps centres beyond the station silhouette plus craft reach, excludes overlaps between staged envelopes and leaves 35 m extra around live contacts. This samples separation and tests the current-frame guard. It does not prove all future Traffic paths disjoint. A conflict can cause a craft to disappear and the change of shift can be abrupt.

## Flight measurements

Seed 47, system 248, trade ring, cockpit, 1280 × 800, Vite development build, Chromium on ANGLE Metal Apple M5 Pro. The fixture held the game and set the activity clock independently. Two runs per arm in off/on/on/off order, each with 30 settling frames then 41 animation-frame intervals. Draw calls and triangles are renderer submissions across the frame. The time ranges are the two run medians. The machine was shared and the frame limiter was not isolated. Timing differences are inconclusive.

| Camera km | Activity | Calls | Triangles | Median ms | p95 ms |
|---|---|---:|---:|---:|---:|
| 3.618 | off | 645 | 4,014,694 | 12.8–14.9 | 26.1–26.3 |
| 3.618 | on | 699 | 4,272,034 | 12.9–14.1 | 26.2–26.3 |
| 14.992 | off | 592 | 3,427,670 | 11.5–15.6 | 26.1–26.3 |
| 14.992 | on | 634 | 3,470,016 | 13.6–14.3 | 15.7–16.1 |

Warm renderer geometry and texture counts were 761 and 71 at the near position, 791 and 71 at the distant position in both arms. The pool remains allocated when detached. The earlier 429541e2 run submitted 5,396,380 triangles at 3.618 km with full capital detail. The revised policy uses reduced detail beyond 1 km and outline beyond 8 km for the capitals. Close work tools draw within 3 km of the yard. Cold installation stalls and a release-build GPU profile remain unmeasured.

## Verification

The production build including the 25 MiB file-size check, launcher wiring, format, Biome and comment lint, and 193 tests across ten affected files passed. The full selector reported 141 probes. Sage review, the subsequent smoke gate and the principal's merge decision remain pending. The full-suite selector count is not a browser pass.

The hardware browser check used the local checkout and the production flight renderer. The seed 42 trade approach used the repository docking profile, manually aligning the ship each step or engaging the computer. Both obtained clearance and docked with zero impacts. Activity was attached for 356 manual and 551 computer render steps. A separate test of normal startup aborted the Bollard, Bastion and Rampart requests. After five jump-world and scene rebuild transitions between systems 248 and 0, all four roles still rendered. The last two passes matched exactly at each stop, with 18 pooled models and respectively 1340/79, 1530/79, 1026/95 and 1031/96 renderer geometries/textures at trade, yard, refinery and outpost. The test used direct jump and rebuild hooks. It did not fly the charging sequence. The forced full-catalogue boot fixture waits on failed downloads and timed out, so it cannot establish background fallback.

The local review includes twelve 1280 × 800 clips of forty frames each. The cockpit fixture aims along an offset from the docking axis. Tracking views use the game's shot camera. Condition overrides exercise presentation on one ring. These captures do not independently establish natural incidence or the legibility of every condition from an unassisted approach.

The canonical capture stopped at the chart hover assertion. Fresh runs of the crowded and isolated views lost the expected labels. A scoped continuation reached a pre-existing call to the missing Game method `stepDeathSequence` in both death placers. Neither the game method nor the placers changed here. The local gallery contains 121 of 125 canonical previews across the stopped runs and the successful 73-view continuation. No complete canonical run or before/after reference pair is claimed.

The major-change entry uses the local date 2026-12-25 provisionally. Confirm the day it reaches main before delivery.

A separate local diagnostic copy used the current death presentation's step method. It produced both death previews on hardware. The canonical script was left unchanged. Waiting for 80 stable chart viewport frames still yielded no hover label for the crowded prediction. The two chart assertions and the two obsolete death placers remain unresolved in the canonical harness.
