# Courier A dashboard

The reference is the approved digital Courier A cockpit study in #1541, generated for Seelite on 2026-12-22. The GLB embeds its PNG as the dashboard atlas. Only the solid frame uses the atlas. The openings show independent live instruments, and the world above the lip comes from the game.

Run `node spikes/courier-deck/build.mjs` from the project root to rebuild from the embedded image. An optional first argument replaces the atlas with a 1672 × 941 source. The generator owns the outline, projection, wells and lip. The runtime registers the mesh and instrument planes against the same reference framing.

For an isolated local check, serve Vite on port 5267 and run `node spikes/courier-deck/check.mjs`. Add `--status` to exercise the reserved berth and scanner-equipped path in a no-save tab. Local screenshots go to the system temporary directory.

The canopy is extracted from the original Courier cockpit at its existing eye and pitch. The exterior hull has paired longitudinal rails following the tapered glass. The interior uses the matching swept supports with outboard ribs. Neither model is changed.

The cockpit combines hardware by material. The canopy selector welds equal positions for connectivity only, then retains whole components reaching the high side supports, front sill or lamp feet. The outboard studs below the ribs sit clear of the tubes, so those eight studs are omitted. The new geometry keeps the original normal and UV seams and shares its materials with the cabin. A change to the cabin layout requires checking the selection against the new source.

Run the local check with `--canopy` for normal and wide framing and a return from the port console.

The wide lens reveals console extensions on the sides and beneath the main wells. The generator reuses the embedded atlas for the recessed trim. Four retaining collars follow the original hoop splines. The metal finish uses one pair of 256 × 256 procedural maps per frame assembly. The colour map supplies worn paint and scratches. The second map carries bump, roughness and metalness. The original cabin, rubber and work lights keep their existing materials.
