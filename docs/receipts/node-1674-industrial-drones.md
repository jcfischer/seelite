# The shipyard work drones as two machines

Node #1674. Mite 03 and Builder 12 used to be one shape at two scales. Their
geometry is now in `src/yard-drones.ts`.

## Shapes

| Drone | Span | What it is |
|---|---|---|
| Mite 03 | 3.36 m | Open truss frame, sensor mast, cable reel, four guarded fans, magnetic feet, and a scan bar that turns with the inspection fan |
| Builder 12 | 6.72 m | Girder chassis, two caged fans, power pack, counterweight, two clamp arms and a welding boom |

Each arm has two rigid links, a tool and a hydraulic ram. The links are solved
each frame to the plate and seam targets the old arms used.

## Behaviour that changed

- The torch swings back to the start of the seam while it is raised. Before, it
  jumped 4.3 m when the cycle wrapped. Contact and weld timing are the same.
- The centre of the inspection sweep moved 0.6 m away from the plate. The two
  spans overlapped by 4 cm at the end of the old sweep.

## Deck

The deck under the drones is dark steel in seven staggered plates
(`src/yard-deck.ts`), with the wear painted per vertex. It has no texture: every
shared plating map carries streaks, and at this size they read as planks.

The work bay is now marked for the ambient occlusion and shadow passes. It was
not before, so the occlusion pass saw the ship under the deck and drew the
ship's seams on it, and on the drones.

## Cost

Whole work bay, counted from the scene graph. It draws within 3 km, as before.

| | Draw calls | Triangles |
|---|---:|---:|
| Before | 40 | 1,669 |
| After | 38 | 25,467 |

Whole frame against main, one camera per view in each yard:

| View | Draw calls | Triangles | Of which shadow pass |
|---|---:|---:|---|
| Cockpit | +18 to +22 | +48,496 to +48,544 | none |
| Chase | +36 to +38 | +73,170 to +73,194 | 20 calls, 24,698 triangles |

Frame time was not measured.

## Clearance

The nearest drawn yard surface to either drone, over 20 s of motion in 0.5 s
steps, on drone points merged to 0.7 m:

| Form | Before | After |
|---|---:|---:|
| Gantry Works | 90.7 m | 90.8 m |
| Foundry Hangar | 81.5 m | 81.0 m |
| Crescent Slipway | over 90 m | over 90 m |

The 10.8 m of working room in the Foundry Hangar is set by the ship's hull, not
by the drones.

## Light

The drones use one plated hull material, so the yard's probe grid lights them
as it lights the ship. The two floods under Builder's girders draw a warm pool
on the deck. The pool is a blended disc, not a light.

## Range

The near camera cuts off at 10 m, so a pilot sees the drones from no closer
than that. The close captures stand 12 to 15 m away and use a longer lens.
