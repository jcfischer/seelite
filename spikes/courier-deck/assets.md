# Courier A dashboard

The reference is the approved digital Courier A cockpit study in #1541, generated for Seelite on 2026-12-22. The GLB embeds its PNG as the dashboard atlas. Only the solid frame uses the atlas. The openings show independent live instruments, and the world above the lip comes from the game.

Run `node spikes/courier-deck/build.mjs` from the project root to rebuild from the embedded image. An optional first argument replaces the atlas with a 1672 × 941 source. The generator owns the outline, projection, wells and lip. The runtime registers the mesh and instrument planes against the same reference framing.

For an isolated local check, serve Vite on port 5260 and run `node spikes/courier-deck/check.mjs`. Add `--status` to exercise the reserved berth and scanner-equipped path in a no-save tab. Local screenshots go to the system temporary directory.
