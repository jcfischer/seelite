# Save probe split (node #1803)

The measured cut is immediately before §11.4, the pointer-store rows. The
original run spent 145.723 s before that heading and 287.356 s from it onward.
The latter rows already opened their own browser contexts. They now run as
`probe-save-storage`, with their own metadata boot. `probe-save` keeps the
store-cost, fault-badge, trade and flight-restore scenarios.

## Measurements

Baseline: `f8f82a5e`, the original probe with section timing and the row pin.
The scenario source is unchanged from `783ff866`. Command:

`npm run probe:one -- probe-save --show-output --log /tmp/node1803-save-baseline.log`

Result: **49/49 checks, 433.9 s**, peak load 7.3 on 18 cores. Hardware renderer:
ANGLE Metal, Apple M5 Pro. This was one run, with no other probe beside it. At
the sampled process table the probe renderer used about one CPU core; the host
load was 4.73 on 18 cores. Section clocks include the work until the next named
boundary; the docked-badge section includes the first reload.

| Baseline section | Seconds |
| --- | ---: |
| store and debounce | 27.055 |
| flight fault badge | 3.351 |
| trade and docked restore | 1.529 |
| docked fault badge | 30.440 |
| in-flight restore | 83.348 |
| pointer upgrade | 27.536 |
| blocked upgrade | 27.377 |
| version change | 29.293 |
| pointer transactions | 27.403 |
| shipment and witness reload | 28.848 |
| freight reload | 58.191 |
| yard reload | 88.708 |

The storage half passed **18/18 checks in 306.7 s**, peak load 8.1 on 18 cores,
on source commit `f83a721c`. Command:

`npm run probe:one -- probe-save-storage.mjs --show-output --log /tmp/node1803-save-storage.log`

The flight/save half passed **31/31 checks in 151.9 s**, peak load 7.9 on 18
cores, on the same source commit. Command:

`npm run probe:one -- probe-save.mjs --show-output --log /tmp/node1803-save.log`

| Runner invocation | Checks | Seconds | Peak load |
| --- | ---: | ---: | ---: |
| Original single probe | 49/49 | 433.9 | 7.3 |
| `probe-save.mjs` | 31/31 | 151.9 | 7.9 |
| `probe-save-storage.mjs` | 18/18 | 306.7 | 8.1 |

The longer half therefore took 306.7 s in its observed standalone run, clearly
below the original 433.9 s. The baseline ran at about 05:24–05:31 UTC, storage
at about 05:42–05:47 UTC, and flight/save at about 06:08–06:10 UTC on 2027-01-01.
The standing ten-minute GPU-lock gap was observed between acquisitions, and
the full host suite ran between the two final standalone measurements. No
full host suite ran beside a browser measurement. A few short characterization
and routing test runs overlapped the baseline; the two final standalone
measurements ran without other test commands.

Standalone commands
use full filenames, because the runner matches a substring: the short
`probe-save` pattern would now select both. Routing tests verify that each
full filename selects exactly its own probe. Each uses the same
hardware lane and the unchanged default 600 s per-probe limit. These are
individual observed durations, not a statistical performance estimate or a
claim that the total work became faster. Splitting adds a metadata boot.

## Preservation and ownership

The characterization fixture was committed before the move in `f8f82a5e`.
It pins all 49 original names to their predicate ASTs, consuming each exactly
once across both scripts and the unchanged yard helper. An additional AST
comparison against `783ff866` confirmed that all 63 retained flight-section
statements, 79 moved storage-section statements and both metadata statements
are unchanged after ignoring comments, formatting and the section timers.
This comparison includes fixtures, waits, render windows and assertion inputs.
The only new scenario setup is the storage probe's metadata page: it writes a
record through the live backend, reads the actual key separator and exported
constants, then closes before any pointer-store context opens.

The seed, origin guard, Chromium launcher and section timer live once in
`scripts/lib/save-probe.mjs`. Each entry point calls the existing shared tally
directly, as the static launcher-wiring gate requires. Both catalog entries
describe their own rows.
Both declare `src/save-store.ts` and `src/save-envelope.ts`; the storage half
retains the former yard and freighter roots. Routing tests exercise both save
source changes and edits to the shared helper.

This is probe organization work, with no game code or launcher-configuration
change.
The Git-based selector expands to all probes because the catalog changes;
`/tmp/node1803-selection.log` records that fallback. The worker contract limits
this run to routing tests, both changed probe contracts, build and local lint
gates. This follows the explicit worker scope, not an automatic narrowed
selection. It is not a full
browser-suite pass. The worker contract
leaves PR publication, Sage and the final browser gate to the supervisor.
There is no player-visible change under the definition in `src/changelog.ts`.

## Row names before and after

Before, all rows below ran through `scripts/probe-save.mjs`; rows 47–49 are
reported by the `scripts/lib/yard-save-probe.mjs` helper it calls. The row name in the middle
column is identical before and after. After, 31 rows run through
`probe-save` and 18 through `probe-save-storage`, including the same yard
helper. The metadata row moves from first to second.

| Before row | Row name, unchanged | After probe |
| ---: | --- | --- |
| 1 | the page names every §11.4 constant and a record key can be read back | probe-save-storage |
| 2 | a save at T4 byte scale survives a real IndexedDB write and read | probe-save |
| 3 | the debounce window is above a whole median save, both halves | probe-save |
| 4 | the bytes T4 adds cost under a tenth of the debounce window | probe-save |
| 5 | and remains a bounded player-visible window | probe-save |
| 6 | with no save fault held, the badge is not drawn | probe-save |
| 7 | a debounced write that fails fewer than SAVE_RETRY_LIMIT times in a row never shows the badge | probe-save |
| 8 | in flight, a debounced write failing SAVE_RETRY_LIMIT times shows the badge, on top of the glass | probe-save |
| 9 | clicking the badge opens the Commander overlay with the fault it holds, sentence then detail | probe-save |
| 10 | while the overlay is open the badge is not drawn | probe-save |
| 11 | and it is drawn again once the overlay closes, with the fault still held | probe-save |
| 12 | and a good debounced write clears it | probe-save |
| 13 | the docking computer reaches a berth, so there is a market to trade in | probe-save |
| 14 | buying moves the price on the same visit | probe-save |
| 15 | the page boots with a live save store | probe-save |
| 16 | the saved clock is the sim's, not the last world writer's | probe-save |
| 17 | a cruise save round-trips its regime and throttle | probe-save |
| 18 | the lastDocked checkpoint names the station the ship docked at | probe-save |
| 19 | while docked, a debounced write failing SAVE_RETRY_LIMIT times shows the badge over the station console | probe-save |
| 20 | and a good debounced write clears it while docked | probe-save |
| 21 | a failed dock flush shows the badge at once, holding both records | probe-save |
| 22 | a debounced write that fails and then lands does not clear a dock-flush fault, nor replace its words | probe-save |
| 23 | and the next good dock flush does | probe-save |
| 24 | the reloaded page loaded the save rather than reporting a fault | probe-save |
| 25 | the market's memory of the player survived the reload | probe-save |
| 26 | and the world clock came back in seconds, not minutes | probe-save |
| 27 | a docked save reloads docked at the same station | probe-save |
| 28 | an in-flight save restores the ship where it was, not at the arrival point | probe-save |
| 29 | and keeps the attitude it was saved with rather than facing the star | probe-save |
| 30 | a cruise save comes back at rest in normal flight, keeping its place | probe-save |
| 31 | a save taken tumbling resumes tumbling | probe-save |
| 32 | and a save taken in normal flight at rest resumes at rest | probe-save |
| 33 | a version-1 database already holding saves opens under version 2 with every record intact | probe-save-storage |
| 34 | slots() lists the Commanders and not the pointer store | probe-save-storage |
| 35 | a version-1 connection left open produces the named blocked fault, a boot, and the same fault on a later call, not a hang | probe-save-storage |
| 36 | a connection the game holds steps aside for a newer version, and its next write fails by name | probe-save-storage |
| 37 | copySlot carries both records in IndexedDB, and refuses a Commander with none | probe-save-storage |
| 38 | takeMeta in IndexedDB returns the one-shot once, then nothing | probe-save-storage |
| 39 | an old commander without an incident remains playable | probe-save-storage |
| 40 | the real save envelope reloads three incidents from IndexedDB | probe-save-storage |
| 41 | a survivor's last conversation and refusal, and a station that got its cargo back, reload from IndexedDB | probe-save-storage |
| 42 | reloaded witness knowledge, pending passage and held items appear in the Journal | probe-save-storage |
| 43 | with no industry policy a load is refused | probe-save-storage |
| 44 | a load saved before arrival boots from IndexedDB as it was committed | probe-save-storage |
| 45 | the same load boots after its loss with its provenance and obligation | probe-save-storage |
| 46 | repeated settled transfers do not grow the save | probe-save-storage |
| 47 | pre-feature v7 commander boots without yard conversion | probe-save-storage |
| 48 | cockpit deposits a partial 1.5 t project with a visible saved balance | probe-save-storage |
| 49 | reloaded yard shares and exact acquisition basis survive a system voyage and return | probe-save-storage |

## Host checks

`npm test` passed once: **13,180 tests, zero failures**, 222 snapshots,
across 770 files in 1178.83 s. The same command then invoked
`MUTATION_CONCURRENCY=4 npm run test:mutation:changed`, which refused its
dirty-checkout preflight. That gate is rerun alone after the receipt and
runner-selection test are committed, as its clean-HEAD requirement demands.
The unit suite is not repeated. No production TypeScript file changed.

Build, formatting, lint, comment lint, launcher wiring and the focused routing,
row-preservation and URL checks passed.

## Evidence

- Full host test log: `/tmp/node1803-full-tests.log`.
- Clean-HEAD changed-mutation log: `/tmp/node1803-mutation.log`.
- Baseline log: `/tmp/node1803-save-baseline.log`.
- AST equivalence: `/tmp/node1803-equivalence.json`.
- Selection diagnostic: `/tmp/node1803-selection.log`.
- Flight/save standalone log: `/tmp/node1803-save.log`.
- Storage standalone log: `/tmp/node1803-save-storage.log`.
- Wiring and URL checks: `/tmp/node1803-wiring-tests.log`.
- Independent runner selection checks: `/tmp/node1803-selection-tests.log`.
- Focused tests: `/tmp/node1803-focused-tests.log`.
- Build: `/tmp/node1803-build.log`.
- Format, lint and comment gates: `/tmp/node1803-{format,lint,comments}.log`.
