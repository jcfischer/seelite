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
