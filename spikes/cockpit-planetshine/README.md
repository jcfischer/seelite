# Planetshine in the courier

Run `npm run dev -- --host 127.0.0.1` and open
[the cabin study](http://127.0.0.1:5173/spikes/cockpit-planetshine/) on the
port Vite prints. This dev page shares the [station study](../planetshine/README.md)
disk integration and world palettes. It opens no game or save.

## What to look for

1. Choose **Wide** and **Auto roll**. Watch the opposite canopy strut and
   the rim of the scanner as the planet moves over the windscreen. Stop the
   roll and hold **B** for the matching baseline. Use **Split** to move the
   comparison across a fitting.
2. Switch between **Ocean**, **Desert** and **Ice**. Start at the exaggerated
   8× gain to locate the reflection, then compare 5× with the station study
   and 1× with the unamplified estimate. The two scenes use different materials.
3. Drag to look around without changing the ship's attitude. **Pilot** restores
   the forward view. **H** hides or restores the controls.
4. **Below sill** puts the disk under the dashboard. **Night** puts the
   unilluminated hemisphere towards the ship. Both should match **Off**.
   **Reset** returns to the initial pose. Longitude turns the terrain, while
   phase changes the sun. The reflected tint represents a whole world class.

## Scope

The viewer loads the courier model, console and perimeter lamps, camera
settings, planet shaders and faint stars from the game. It renders the cabin
over the world in a separate pass. The scanner and readouts are fixed
fixtures on the model's screen mounts. The live flight HUD, outer hull,
post-processing and simulation are absent.

Each sample of the planet's disk is rotated into ship coordinates and
attenuated near the sill and rear bulkhead before being summed. This smooth
angular mask approximates the opening from one position. It does not trace
individual shadows cast by the frame. The four weighted directions drive
diffuse light on non-emissive standard materials. Their mean direction
centres a soft specular highlight whose width follows apparent disk size and
roughness. The display and label materials bypass both terms. Direct sunlight
and cabin lamps stay active on both sides of the comparison.

## Checks

Run from the repository root, adjusting the origin to match the server.

```sh
bun test spikes/cockpit-planetshine/canopy.test.ts spikes/planetshine/light.test.ts
SEELITE_PROBE_RENDERER=hardware node spikes/cockpit-planetshine/check.mjs http://127.0.0.1:5173
SEELITE_PROBE_RENDERER=hardware node spikes/planetshine/check.mjs http://127.0.0.1:5173
```

The cabin check compares RGB changes, fixed regions inside three displays,
and complete frames for night and below-sill cancellation. It also exercises
roll, baseline hold, view presets and full view. These comparisons test the
study only. Frame cost and readability in actual flight remain open.
