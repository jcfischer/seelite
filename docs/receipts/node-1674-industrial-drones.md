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

## Cost

Whole work bay, counted from the scene graph. It draws within 3 km, as before.

| | Draw calls | Triangles |
|---|---:|---:|
| Before | 40 | 1,669 |
| After | 38 | 23,347 |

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
than that. The close captures stand 14 m away. The detail captures use the same
stand with a longer lens.
