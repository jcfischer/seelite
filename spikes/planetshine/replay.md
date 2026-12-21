# Courier flight baseline

The station and cabin study pages hold their own lighting and instruments.
This replay opens the game with the real courier, flight HUD, authored
Coriolis, clearance and docking. It uses seed 42, XEXERA (galaxy 0, system 4).
The page starts without a save and installs the docking computer in the replay
commander. No game assets, lighting or graphics defaults are changed by this
study.

From the root of the study checkout, install the locked dependencies with
`npm ci`, then start Vite.

```sh
npm run dev -- --host 127.0.0.1 --port 5317 --strictPort
```

Run the capture from another shell on the same machine.

```sh
SEELITE_PROBE_RENDERER=hardware node spikes/planetshine/replay.mjs \
  http://127.0.0.1:5317 /tmp/seelite-1497-evidence
```

The replay takes the repository's shared browser lock, so hardware captures
wait behind a running probe. It alternates three fresh browser contexts per
quality at a 1440×900 viewport and device scale one. The evidence directory
holds a separate JSON and camera image per run. The JSON records the actual
drawing-buffer resolution, system, parent, simulation clock, ship position
and velocity, attitude, camera, throttle, settings and docking snapshot.

- **Shadow approach** starts co-moving just outside the slot, with a small
  inward velocity. The parent-facing side and the station's orbital phase
  come from the production generator.
- **Slot traversal** requests clearance and uses the docking computer. The
  setup fast-forwards the approach to the aperture, then renders the arrival
  traversal step by step. It checks that the courier reaches a berth.
- **Safe close pass** starts outside the station's radius on a parallel
  clearance line. The replay checks the collision counter.
- **Sunlit orbit** and **planet roll** are a separate orbital pass in the
  same system. The replay places the courier above the lit face, then
  compares a forward view with a scripted roll. The orbital pass does not
  claim to be a continuous flight from the berth.

Frame time is the browser's requestAnimationFrame period, measured across
each capture block. The GPU result reports the game's composer timer and its
availability status. Loading cost is elapsed time from navigation through
boot and sky readiness in a fresh context with the full model set. The Vite
server and Chromium process remain warm across contexts. Simulation time is
held between explicit steps to keep the same initial conditions in each
capture. Use the timing range of the matched runs as a local baseline.

## Recorded baseline

The capture ran against game revision `13d20521` with replay revision
`f38ccff7` and Chromium's windowless hardware lane on an Apple M5 Pro
(ANGLE Metal), at 1440×900. The station was ESISATMA (`station-trade`,
form a), orbiting XEXERA II (`planet-1`). At the 4780 s placement, the
station-to-sun ray passed 3913.57 km from the centre of the 6021.41 km
parent, placing the station on its geometric shadow side. The docking
computer reached the `overhead-deep` berth. The separate orbital pass started
1.35 parent radii out on the lit side.

Raw timing arrays, poses and images are in `/tmp/seelite-1497-evidence/final/`
on the capture machine. The run JSON names the graphics settings and the
measurement start, end and capture poses. The images include the live cockpit
inside the slot and the planet above the windscreen before and during the
roll. Standalone study check logs are in the parent evidence directory.

Ranges below span the three runs per quality, with 90 frame intervals in
each run and scene. Median and p95 describe browser frame cadence. The
game marked the ANGLE Metal GPU timer untrusted on all 30 scene captures,
so the JSON preserves its status and reason without publishing a GPU time.

| Scene | High median ms | High p95 ms | Low median ms | Low p95 ms |
| --- | ---: | ---: | ---: | ---: |
| shadow-approach | 10.70–11.80 | 27.00–27.20 | 10.20–10.90 | 17.50–27.20 |
| slot-traversal | 10.70–11.00 | 27.10–27.20 | 10.70–11.60 | 27.00–27.10 |
| safe-close-pass | 11.45–11.95 | 27.20 | 11.05–11.45 | 27.10–27.20 |
| sunlit-orbit | 10.05–11.25 | 25.70–27.10 | 10.15–11.40 | 25.30–27.10 |
| planet-roll | 11.00–11.70 | 26.70–27.10 | 10.35–11.70 | 27.10 |

Navigation through boot and sky readiness took 28.27–31.45 s on high and
28.63–30.57 s on low. The browser's resource timing buffer filled during
boot, so the transfer bytes in the JSON are a lower bound.

The eclipsed approach is a zero-planetshine control for slot and instrument
readability. The phase angle at the parent is about 154°, where the station
study's visible-cap integral is already zero. A future reflected-light
comparison needs an additional matched Coriolis approach with an illuminated
portion of the parent visible from the station. Keep this eclipse capture as
the control.
