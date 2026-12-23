# Courier A pilot station

The approved 23 December 2026 Blender study is packed in [Courier-A.blend](Courier-A.blend). The hidden reference collection includes the revised exterior canopy and fitting dummy. This asset changes the view from the Courier seat. The exterior ship, its collision envelope and other hulls retain their existing game assets.

From the repository root, with Blender 5.3 available, run

```sh
blender --background --factory-startup --python-exit-code 1 --python spikes/courier-deck/export.py
node spikes/courier-deck/build.mjs
bun test tests/courier-deck.test.ts
```

The Blender export uses model metres with the pilot eye at the origin. Blender +Y becomes glTF −Z. The script groups rigid material batches around the throttle, stick and pedal pivots, skips the pilot and hull reference and replaces the three still images and all three banks of key legends with named plane markers. Each plane stores three corners in metres. The fourth follows from the other three. The Node step assigns the study colours and applies meshopt compression. The runtime projects the live HTML and SVG surfaces onto those planes and shades the metal in the cabin pass.

Use Vite on port 5278 and run `node spikes/courier-deck/check.mjs --hands` for the focused software Chromium check. It drives the controls by dragging projected points, checks release and clicks the available physical selectors. Use `--radar` for the radar keys, `--lock` for pointer capture in full Chromium and `--fit` for panel clearance and map height. The options `--flight`, `--pan`, `--canopy` and `--status` cover a shorter page route, direct turns, both fields of view and an equipped ship respectively. Captures stay in the system temporary directory.

## Centre display

Right-clicking in flight, pressing 8 or clicking ZOOM brings the centre
instrument and its seven keys into reach. Keep 5 for the flight controls
and 2 for the forward view. In the focused view, show the selected
contact’s name, range, relative speed and elevation beside the plot.
Selecting a blip uses the same target selection as LIST. Click again to cycle through overlapping blips.

| Key | Action |
| --- | --- |
| ZOOM | Toggle the focused view without changing the plot settings. |
| RNG − / RNG + | Step the plotted radius down or up within the scanner’s detection range. Show the current radius in km. |
| TRACK | Keep the selected contact in view by adjusting the radius. Keep own ship at the centre. A manual range change cancels tracking. |
| FILTER | Cycle all contacts, ships, threats and navigation. Keep the selected contact visible and indicate the active filter. |
| MODE | Switch between the 3D plot with elevation stems and a top-down plot with above/below markers. |
| RESET | Restore the default range, all contacts and 3D mode. Clear tracking while retaining the flight target. |

These controls change how detected contacts are displayed. They
leave sensor capabilities, weapon targeting rules and the fitted sweep intact.
