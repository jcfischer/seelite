# Planetshine on a Coriolis

This standalone [lighting study](../../docs/plans/visual-improvements.md#1-test-planetshine)
asks whether reflected sunlight can make the docking face easier to read.
Start Vite with `npm run dev -- --host 127.0.0.1` and open
[/spikes/planetshine/](http://127.0.0.1:5173/spikes/planetshine/) on its port.
No game or save is opened.

## Compare

1. Hold **B** to suppress the reflection. Release to restore it. The ocean
   preset should cool the slot face while the sunlit side stays warm.
2. Choose **Detail** and **Split**. Sweep the divider across the paint.
   Change to **Desert** and **Ice** without moving the camera. The bay and
   lamps should keep their own lighting.
3. Compare the default **5×** artistic exaggeration with **1×** for the
   unamplified estimate. The percentage shows the strongest added RGB channel
   on a flat slot-facing diffuse surface relative to the sun's peak channel,
   before the station material gains and tone mapping.
4. Use **Limb** to see the parent. **Day**, **Half**, **Night** and **Far**
   set both phase and centre distance. Changing phase also moves the sun.
   Compare on and off at the *same* phase to isolate planetshine. Night
   should give identical images. Far should leave very little difference.
5. Spin the station or drag to orbit. The slot faces the parent along +Z,
   as in the trade station's [axis rule](../../src/station.ts). From **Rear**
   the opposite flat face should receive no reflected light.

## Approximation

The station samples one spherical parent. Distance is in parent radii, starting
at the [generator's orbit floor](../../src/system.ts). Phase is the angle at
the planet between the station and the star. At zero the visible cap is fully
lit. In low orbit the observer sees less than a hemisphere, so the last
sunlit sliver disappears before 180 degrees.

[light.ts](light.ts) samples equal areas of the projected disk. Each ray hits
the near surface of a unit sphere. Its weight includes the cosine of the
solar incidence angle and the solid angle of its patch divided by π for
Lambertian reflection. Summing the weighted directions in four quadrants
leaves four dot products per shaded exterior fragment. Grouping directions
before clamping approximates the lighting near grazing angles. The viewer
uses fixed RGB reflectances per world class. It never reads pixels back from
the planet to drive the light.

The [viewer](viewer.ts) uses the production Coriolis exterior and detail,
planet shaders, sun, hemisphere and camera fill. It adds diffuse irradiance
only to non-emissive exterior materials. The split uses the same shader and
camera on both sides. Turning it off isolates appearance and cannot measure
the cost of removing that shader code.

This scene uses a compact planet scale, a simple baked reflection environment,
fixed exposure and a stationary test orbit. It omits the live sky, cockpit,
post-processing chain, fixture animation, eclipses and occlusion by other
parts of the exterior. Night tests reflected light alone. The study does
not establish in-flight performance or visual acceptance.

## Checks

From the repository root with Vite running, substitute its origin if needed.

```sh
bun test spikes/planetshine/light.test.ts
SEELITE_PROBE_RENDERER=hardware node spikes/planetshine/check.mjs http://127.0.0.1:5173
```

The browser check compares actual canvas pixels with reflection off and on,
checks the colour direction, distance falloff and night cancellation, and
exercises the comparison controls. The [repository visual review](../../docs/verification.md)
still applies to a future flight integration.
