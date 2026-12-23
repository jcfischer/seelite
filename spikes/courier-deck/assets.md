# Courier A pilot station

The approved 23 December 2026 Blender study is packed in [Courier-A.blend](Courier-A.blend). The hidden reference collection includes the revised exterior canopy and fitting dummy. This asset changes the view from the Courier seat. The exterior ship, its collision envelope and other hulls retain their existing game assets.

From the repository root, with Blender 5.3 available, run

```sh
blender --background --factory-startup --python-exit-code 1 --python spikes/courier-deck/export.py
node spikes/courier-deck/build.mjs
bun test tests/courier-deck.test.ts
```

The Blender export uses model metres with the pilot eye at the origin. Blender +Y becomes glTF −Z. The script groups rigid material batches around the throttle, stick and pedal pivots, skips the pilot and hull reference and replaces the three still images and both banks of key legends with named plane markers. Each plane stores three corners in metres. The fourth follows from the other three. The Node step assigns the study colours and applies meshopt compression. The runtime projects the live HTML and SVG surfaces onto those planes and shades the metal in the cabin pass.

Use Vite on port 5274 and run `node spikes/courier-deck/check.mjs --hands` for the focused software Chromium check. It drives the controls by dragging projected points, checks release and clicks the available physical selectors. Use `--fit` for panel clearance and map height. The options `--flight`, `--pan`, `--canopy` and `--status` cover a shorter page route, direct turns, both fields of view and an equipped ship respectively. Captures stay in the system temporary directory.
