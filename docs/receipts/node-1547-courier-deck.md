# Courier A flight deck · #1547

## Current result

The #1541 study is integrated on seelite-1547 from eb048144. Visual approval
of the production cockpit is pending. See the [readout inventory](../specs/cockpit-text-surfaces.md#courier-a-in-flight)
and [rebuild instructions](../../spikes/courier-deck/assets.md).

The Courier uses a curved glare shield and three recessed wells in the cabin
pass. The dashboard projection follows the three instrument planes. The game
renders the instruments and detail pages in HTML and SVG, including the
original chart host. The old cabin remains available during loading and on
load failure. The dashboard module loads asynchronously at game startup
outside the postcard viewer. Both quality levels use the same asset.

## Asset preflight

The production GLB has four meshes with 541 triangles total and one
embedded PNG. Vite emitted 2,404.67 kB under a hashed URL. SHA-256 is
c4c7ca8112867b9fb4a2d8d472317416fc2b77a61cb2c22d72011e9098377194.
The URL, node names, texture count and geometry depth have automated checks.

## Verification on 2026-12-22

- 177 targeted tests passed across 11 files. Type checking, production build,
  distribution size gate, formatting, lint and launcher wiring passed.
- Chromium with software rendering, 1120 × 700, direct no-save Coriolis
  approach. Opened all 14 pages across two loadouts, changed and reset a
  tuning dial, opened the chart, activated the fitted scanner and returned to
  flight. Throttle changed speed. The status run reached Systems with the
  keyboard, requested clearance and checked the forward and focused berth
  against the live docking snapshot. Local captures include
  built-courier-systems.png, built-courier-clearance.png and built-courier-sweep.png.
- Remaining checks include real-save docking and launch, combat scenarios,
  gamepad hardware, quality-level performance, other views, Sage and PR smoke.
  The local browser checks do not measure GPU cost.

## Canopy restoration · 2026-12-22

The first integration hid the entire original cabin. The deck now switches
the instrument hardware and retains the canopy in its original model space,
including the pilot eye transform, perimeter lamps and planetshine materials.
The five frame meshes use 18,596 triangles from the loaded cabin. They add
no network asset. The dashboard GLB and exterior hull are unchanged.

The targeted cockpit run passed 130 tests across 15 files. A separate
ray check from the authored eye intersects both steel supports and both
graphite ribs, with no hit on the forward axis. Software Chromium showed
the frame at 60° and 80° on the Coriolis approach and after returning from
Flight. Local captures are built-courier-canopy.png and built-courier-wide.png.
