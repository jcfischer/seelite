# Receipt: smooth game start, system entry and LOD changes

Branch `perf/smooth-system-entry`. The principal reported a stutter when the
game starts, when a jump arrives in a new system, and a smaller one when LOD
models change. This receipt holds the figures. The evidence files stay outside
the repository, as the stack rules require.

## Instrument

`scripts/measure-entry-hitches.mjs` records every animation-frame interval and
marks the game start, the jump charge and arrival, a fly-by past the stations,
each traffic hull joining the scene, and each station LOD band change. It
names every WebGL call slower than 3 ms. For a slow `getProgramInfoLog` call it also
names the scene and object being drawn, and the cache-key positions in which
the program differs from the others of the same name. `--cpu <window>`
records a Chrome CPU trace of one window.

```bash
LONG_MS=20 node scripts/measure-entry-hitches.mjs --production --phases boot,jump,flyby,approach --hulls
LONG_MS=20 node scripts/measure-entry-hitches.mjs --production --phases boot,jump --cpu jump --trace /tmp/jump.json
```

All figures come from production builds (unminified, served by `vite
preview`), Chrome with ANGLE on Metal, an Apple M5 Pro, a 60 Hz display, and
seed 47. Other agents ran probes and test suites on the same machine during
most runs, so a single frame of 33 ms is within noise. A figure is counted only
when it repeated across runs.

## Results

| Moment | Before | After | Change that moved it |
| --- | --- | --- | --- |
| Jump cut frame | 466-683 ms | 66 ms | lightmap streaming, arrival behind the dark, early reverbs |
| Frames after the jump | 32-66 ms | 0-1 frames of 33 ms | arrival behind the dark |
| First key press (New game) | 183-250 ms | under 20 ms | audio context opened during loading |
| New-game window (nebula sky) | 50-67 ms | under 20 ms in most runs | environment compiled before the swap, first use off the frame |
| Traffic hull joining the scene | 217-266 ms | under 20 ms, a 33 ms frame in some runs | one hull a frame, joined once linked; nav lights warmed; back-face programs |
| Station LOD band change | 33 ms | under 20 ms | first use off the frame |

## What each commit fixed

1. **Shipyard lightmaps** (`ce02d80e`). The three 4096² lightmaps decoded and
   uploaded on their first draw (215-365 ms each). They are now decoded off
   the main thread and uploaded one 32-row strip per frame (512 KB, under
   0.5 ms). A benchmark found strips of 128 rows or more, and whole uploads,
   stalled for about 30 ms. A one-off scratch check (`eq-check.mjs`, not
   committed, and no test covers it) read the streamed pixels back as
   byte-identical to a whole upload at mip levels 0, 6 and 12 for all three
   yards.
2. **Audio context** (`e9acf6a6`). The first `AudioContext` in a page costs
   210-245 ms. It is now created, suspended, during loading, and the first key
   press only resumes it.
3. **Traffic** (`e889a459`). Each hull that came into range was built and
   drawn on the same frame. Now one hull is built per frame, compiled, and
   added to the scene once its programs have linked.
4. **Jump arrival** (`421914f4`). While the witchspace exit's dark covers the
   frame, the far and approach layers are held back. The relief warm-up runs
   one path per frame, and the new system's programs compile in parallel. The
   departed system is disposed only once the new one holds its programs, so
   shared programs are no longer deleted and relinked.
5. **Nebula sky** (`c5523cc8`). The finished nebula's environment map is part
   of every lit program's key. The layer scenes now compile against the new
   map before it is swapped in. `compileWhenReady` waits on the programs that
   its compile produced, because a frame drawn meanwhile switches each
   material back to its old program.
6. **First use** (`4222ac93`). Three defers its `getProgramInfoLog` check to a
   program's first draw. On ANGLE's Metal backend that check blocks for 5-25 ms,
   even after the link reports complete. `compileWhenReady` now runs it in
   timer ticks, within a 4 ms budget per tick. The shared nav-light material
   is warmed once at construction.
7. **Back-face programs** (`d0d92f64`). Three draws a transparent,
   double-sided material in two passes, so it has a second, back-face
   program. That program now gets its first use too. It was found through the
   Porter's canopy glass, where the two keys differed only in `flipSided`.
8. **Reverbs** (`8647a542`). The impulse (10 ms) and each bus's convolver
   (8 ms) used to be built on the first send, which was the witchspace flash.
   They are now built in timer ticks once audio starts.

## Not yet addressed

- **The jump cut frame is still 66 ms.** In the CPU trace, `rebuildSystem`
  takes 58 ms of it. Building the station form takes 27 ms, mostly
  navigation-light raycasts. The traffic actors entering take 15 ms, and the
  environment bake 10 ms. Getting under one frame means splitting the rebuild
  across the tunnel's frames.
- **The loading screen** runs about 30 s of 100-380 ms frames. Each frame is
  one LOD reduction step (meshopt simplification and creased normals) on the
  main thread. A worker would remove them. The same steps cause occasional
  long frames when a model installs in the background after boot.
- **The first frame after loading** takes 534-817 ms.

## Follow-up: the jump cut frame (#1663)

Branch `perf/jump-cut-frame`, same instrument, machine and seed.

| Moment | Before | After |
| --- | --- | --- |
| `performJump` in the CPU trace | 67.3 ms | 17.1-21.8 ms |
| Jump cut frame | 83.3 ms (66 ms in the runs above) | 17.7 ms, and 33.3 ms in one run |
| Worst frame after arrival | 167.4 ms | 32.5-33.4 ms |

1. **Navigation mounts.** The six casts that seat a Coriolis-pattern
   station's strobes and beacons ran on every build, 23.7 ms of the station
   build. They now run once, when the builder is made at load.
2. **Arrival sky.** The equirect bake and its PMREM (10.6 ms) run as the
   first arrival step, behind the dark, before the programs compile.
   `whenSkyReady` holds until that step.
3. **Nebula framebuffer check.** `checkFramebufferStatus` ran on every
   strip of the nebula bake. It is a synchronous round trip to the GPU
   process, and one call took 145 ms just after an arrival. It now runs
   once, after the last strip.
4. **Hauler bounds.** Entering a system recomputed the hauler bounds of every
   system within reach (9.5 ms). They are cached per galaxy, and the jump
   charge fills the destination's, one system per frame.

5. **Tunnel program.** The witchspace tunnel's program was first drawn on
   the cut frame (programs 137 to 138 there) and its first use cost 3-5 ms.
   The charge compiles both of the pass's programs; the cut now creates no
   program (138 before and after).
6. **Interior slice.** The interior refresh that the jump starts ran its
   first 4 ms slice inside `performJump`. It now waits one install frame.

Still in the cut frame: the witchspace sound, 5-10 ms (`playShock` builds
15 metal strikes and `playRide` all the ride's rattles up front, as Web
Audio nodes). Moving that is a change to the sound engine's scheduling and
is left for a decision. After arrival, one relief warm-up step takes 12 ms.

One traced run had a 483 ms frame at the `jump-charge` mark, where the
instrument starts CPU tracing. Two untraced runs of the same head
(`ctl-1`, `ctl-2`) had none: charge-phase worst 49.8 and 33.2 ms.
The runs for units 5 and 6 (`u5-1` traced, `u5-2`) ran beside other
sessions' work at a load average of 12, so their frame intervals (33-50 ms)
are not comparable with the table; the program counts and the trace
attribution are. Two untraced runs of the final head (`fin-1`, `fin-2`,
load average 13-17) each had one frame over 25 ms in the whole jump, 33.4
and 33.3 ms, and every other charge and arrival frame at or under 17.8 ms.

Evidence, not committed: `base1`, `u2-1`, `u4-1`, `u4-2`, `ctl-1`,
`ctl-2`, `u5-1`, `u5-2`, `fin-1`, `fin-2` (`.log`/`.txt` and `.json`), and the
attribution script `attr.mjs`.

## Follow-up: the witchspace sound (#1663)

The principal chose to spread the strikes. A paced one-shot (`playShock`,
`playRide`) builds only the strikes due within `PACED_HORIZON_S` in the
frame it starts. A `Pacer` (`src/audio-pacer.ts`) builds the rest on later
tasks, at the times they would have had. A strike whose time has passed
before it is built is dropped. A stop, the ride's close or a new flash drops
the strikes not yet built. Only the realtime context is paced: an offline
render builds every node before it starts, as before.

The pacer's first version ran its first task at once. A trace showed it
running in the gap between the cut frame's animation frame and the next one,
which stretches the cut frame's interval. Each task now waits about one
frame (`PACER_GAP_MS`), and in the trace the strikes land after the next
frame has started.

| Measure | Main (`47cf5baa`) | This branch |
| --- | --- | --- |
| `setWitchspace` inside `performJump`, traced | 5.2 ms | 2.4-2.6 ms |
| `performJump`, traced | 13.0 ms | 10.0-10.2 ms |
| Animation frame holding `performJump`, traced | 18.1 ms | 14.7-15.0 ms |
| Cut frame, untraced, machine free | 18.5-18.7 ms (2 runs) | 18.6-18.7 ms (3 runs) |

The main traced run shared the machine with another session's probe; the
branch's did not. At frame level both are one vsync with jitter in clean
runs. The worst frame of the jump on both is now the first arrival frame,
33.4 ms, which compiles 12 programs (144 to 156). One of the three branch
runs had no frame over 18.7 ms in the whole jump.

The intermittent 33-50 ms cut frame (no new program, one new texture) was
seen on main as well as on this branch, and also in `ctl-1` and `u5-2`
above. It is not explained. Two runs on this branch with the first pacer
version had it (49.9 and 34.8 ms, load average 11-15); the three runs with
the frame gap did not.

Evidence, not committed: `c-base-t`, `c-pace-t`, `g-pace-t` (traces),
`u-base-1`, `u-base-2`, `u-pace-1`, `u-pace-2` (first pacer version),
`g-pace-1` to `g-pace-3` (`.log`), and the scripts `attr.mjs`,
`when.mjs` and `spans.mjs`.

## Follow-up: the arrival compile frames (#1663)

A trace of main's arrival showed two frames of about 33 ms. In the first,
programs went from 144 to 156; in the second, from 157 to 166. The relief
warm-up was most of both: of its 107 ms over the arrival, 103 ms was
`renderer.compile`, because every step compiled the far, approach and near
scenes whole. Only the planet surfaces change from one step to the next, but
a whole-scene compile recomputes the program parameters of every material in
the scene.

1. **Relief warm-up.** Each step now compiles only the body groups, each
   against the layer scene that holds it, so the lights and the environment
   in the program key are the same as before. The class walk compiles only
   the visual it walks. The relief warm-up fell from 107 ms to 5.2 ms over
   the arrival.
2. **World compile.** The programs the warm-up no longer compiled moved to
   `compileWorld`, which compiled the three scenes in one step: 20 programs
   in one 34.5 ms frame. It now compiles the scenes' children one at a time
   and yields once a frame's share (`WORLD_COMPILE_BUDGET_MS`) is spent. In
   the trace it took four frames, at 1 to 8 ms each, before the far and
   approach layers were released.

| Measure | Main (`d5caaf87`) | This branch |
| --- | --- | --- |
| Relief warm-up over the arrival, traced | 107.1 ms | 5.2 ms |
| Arrival frames over 20 ms, traced | 2 (33.8, 33.3 ms) | 0 (worst 18.7 ms) |
| Arrival frames over 20 ms, untraced, 3 runs each | 1 run with one 33.3 ms frame | none (worst 18.7 ms) |

The main traced run shared the machine with another session's probe at a
load average of 14; the branch's final traced run did not. The untraced runs
alternated branch and main with the machine free (load average 7-10). Main
had the frame in only one of three untraced runs, so at frame level on this
machine the change shows as a 33 ms frame that no longer happens, not as a
shorter typical frame. Three runs of the instrument timed out at the new-game
step under load averages of 14-24 (one on main, two on this branch) and gave
no figures.

Evidence, not committed: `arr-base2` (main, traced), `arr-b1` (relief
warm-up only, traced), `arr-b2` (both changes, traced), `arr-u-base-1` to
`arr-u-base-3` and `arr-u-pace-1` to `arr-u-pace-3` (`.log`), `ps.log`
(`probe-planet-surfaces`).

## Evidence files

Kept in the session scratchpad and not committed: `base1`, `prod1-4`,
`fix1`, `fix2`, `fix2cpu`, `ng1-6`, `jw1-2`, `jd1-12`, `lod1-6`, `fu1-7`,
`rv1-2`, `jt1` (`.txt` output, `.json` traces), and the benchmark scripts
`upload-bench.mjs`, `strip-bench*.mjs`, `eq-check.mjs` and `audio-bench.mjs`.

## Follow-up: the frame after the cut (#1663)

The intermittent 33-50 ms frame at the jump is the frame after `performJump`,
the first arrival step. The instrument still counts it in the charge phase,
because the `jump-arrived` mark is set after a poll. On main that frame ran
the first collision step in the new system, which built and measured the
proxies of stations never seen before (`stationProxyOf`, `proxyReachKm`),
and the arrival sky bake (`bakeSky`). In a traced main run the frame took
34.0 ms: the collision step 11.3 ms, the sky bake 11.4 ms, the render 5.5 ms.
Its script time sits near the frame budget, so whether it drops a vsync
depends on load. The new texture in that frame comes from the sky bake's
PMREM, on every jump, slow or not.

The charge now builds and measures each destination station's proxy, one
per frame (`warmStationProxies`), before it fills the hauler bounds.

| Frame after the cut, untraced, 3 alternating runs each | Main | This branch |
| --- | --- | --- |
| Script time | 22.8-24.2 ms | 13.0-17.6 ms |
| Runs with a frame over 20 ms | 0 | 0 |

Every run shared the machine with the daily probe suite (load average
6-13). The 33 ms interval appeared in one main run outside this table, so
the evidence is the drop in script time, not a frame count. The sky bake,
11-14 ms traced, is what remains in that frame. Charge frames stayed at or
under 18.8 ms.

Evidence, not committed: `cf-t1`, `cf-fix-t1` (traces), `cf-1`,
`ab-base1-1` to `ab-base3-1`, `ab-fix1-1` to `ab-fix3-1` (`.log`), and the
scripts `cut.mjs`, `runab.sh` and `frameattr.mjs`.

## Follow-up: the sky bake after the cut (#1663)

`bakeSky` created a new `PMREMGenerator` on every jump and disposed of it
after one `fromEquirectangular`. Each new generator compiled its blur and
equirect shaders again, so the frame after the cut paid for that compile and
for the first-use program checks. The game now keeps one generator for the
renderer's lifetime. The renderer is created once, in the `Game` constructor.

| Frame after the cut, untraced, 3 runs each | Main | This branch |
| --- | --- | --- |
| Busy time | 18.6, 14.5, 16.8 ms | 11.5, 12.9, 9.2 ms |

| Traced, one run each | Main | This branch |
| --- | --- | --- |
| `bakeSky` | 9.2 ms | 4.5 ms |
| `fromEquirectangular` | 5.1 ms | 0.8 ms |
| `getProgramInfoLog` | 4.1 ms | 0.9 ms |

Every run shared the machine (load average 10-16), so the busy times show a
direction, not a budget. About 3 ms of CPU equirect bake remains in that
frame. One branch run showed a 32.4 ms frame about two seconds after the
cut, outside the frame this change touches; it is not explained yet.
`probe-nebula` and `probe-light-rig` passed on the branch.

Evidence, not committed: `base-1` to `base-3`, `pm-1` to `pm-3` (`.log`),
`baset-1.json` and `pmt-2.json` (traces), `probe-nebula.log`,
`probe-light-rig.log`, and the script `run.sh`.

## Follow-up: the sky bake during the charge (#1663)

After the shared PMREM generator, `bakeSky` still built the equirect sky
image on the CPU in the frame after the cut. Its parameters depend only on
the destination's record, its star colour and the nebula setting, so the
charge can build the image early. The last charge warm step now bakes it
(`prepareDestinationSky`), and the arrival takes it when the parameters
match. An aborted jump, a changed course, a nebula switch or a boot with no
charge bakes the sky as before, because the arrival compares parameters and
not the jump. The PMREM step still runs after the cut.

| Frame after the cut, untraced, 3 alternating runs each | Main | This branch |
| --- | --- | --- |
| Busy time | 12.2, 10.4, 13.3 ms | 7.6, 7.7, 7.5 ms |
| Runs with a frame over 20 ms in the 3 s after the cut | 0 | 1 |

| Traced, one run each | Main | This branch |
| --- | --- | --- |
| `bakeSky` after the cut | 4.4 ms | 0.7 ms |
| `equirectEnvironment` after the cut | 3.3 ms | none |
| `prepareDestinationSky` in one charge frame | none | 3.6 ms |

Load averages were 5-14 for the untraced runs and 13-15 for the traced ones,
and seven of the eight runs shared the machine with another probe, so the
busy times show a direction, not a budget. No charge frame went over 20 ms
in the untraced runs. The traced branch run had one 32.7 ms frame, the first
of the charge, with 8.2 ms sampled and no sky bake in it. The branch run
with a 34.0 ms frame had it about two seconds after the cut, with 10.5 ms
of `getProgramInfoLog` on the `CubemapFromEquirect` program. That is most
likely the nebula install, which still makes its own PMREM generator; this
change does not touch it. `probe-nebula` and `probe-light-rig` passed on the
branch.

Evidence, not committed: `main-1` to `main-3`, `sky-1` to `sky-3`
(`.log`), `maint-1.json` and `skyt-1.json` (traces), `probe-nebula.log`,
`probe-light-rig.log`, and the scripts `run.sh` and `all.sh`, in the
`skycharge` scratch folder.
