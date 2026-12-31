# Every picture comes back after the graphics process is lost

On an iPad in Safari, station and ship hulls went black during a session. Only
lamps and flat colours stayed lit, no setting helped, and a reload repaired it.

Evidence is in `seelite-looks/1793/`: the WebKit harness and its scripts, the logs
`run6.log` to `run9.log`, the frames in `out/`, and the sheets `sheet-fix.png`,
`sheet-fix0.png` and `sheet-intro-fix.png`.

## Cause

WebKit draws in a separate graphics process. When it dies, the page lives on and
gets a new WebGL context, and three uploads every texture again. The decoded
`ImageBitmap`s and the painted canvases belonged to the dead process and read as
transparent black, so a hull whose colour comes from an image turns black.

Killing that process in a private WebKit view reproduces the report, from the
opening through the dock to the look back at the station. **Not proven:** that the
process dies on the iPad, and why. Memory is a guess; the figures are below.

An ordinary context loss had a smaller fault of its own: what was drawn once or
streamed into the context (the sky, its reflections, the planet cubes, the
shipyard lightmaps) did not come back either.

## What is restored, and how

`src/gpu-sources.ts` owns all of it. `tests/gpu-sources.test.ts` scans the source and
fails a model loader, a canvas texture or a bitmap decode made anywhere else.

| Source | Way back |
| --- | --- |
| Images inside a model file | Its encoded bytes, kept as a `Blob`, decoded again |
| Images several models share | Its URL, read again from this site |
| Shipyard lightmaps | Their URL, streamed again strip by strip |
| Station nameplates, cockpit labels, key caps, the star's corona, the galaxy map's haze | Painted again |
| Cockpit readouts, scanner, instruments, Longwall screens, drill overlay | Marked unpainted, so the next update paints them |
| Sky, nebula and reflections | Baked again |
| Planet cubes | Dropped, drawn procedurally, and baked again |

These need nothing: image elements and data textures (the page holds them), and
targets that are drawn every frame.

**Left out:** the developer viewers (`model-viewer`, `courier-cockpit-viewer`,
`coriolis-spike-viewer`), which a reload repairs, and an opened postcard, whose one
frame is not drawn again after a loss.

Images are restored one after another, each old one freed before the next decode.
A loss during the restore starts it over. An image that cannot be read again gets
a plain grey stand-in, and a line asks the player to reload.

**Requests.** The shared images and lightmaps are files of the bundle, served with
an immutable cache header. Offline, they come from the browser's cache; if it has
dropped a shared image, the line above is shown. A lightmap that cannot be read
again leaves the yard without its work lights, as at a boot, and only the console
says so.

**A wait that never ended.** `compile-when-ready.ts` polled the programs of the lost
context. Those threw out of the timer or never reported ready, so a station held
back for its warm-up stayed undrawn. A lost context now ends the wait.

## Checks

Mean brightness of the frame, out of 255, in WebKit on a Mac:

| View | Before the loss | After, old build | After, this change |
| --- | --- | --- | --- |
| Trade ring and ship | 13.8 | 2.0 | 13.8 |
| Shipyard | 14.3 | 1.7 | 14.4 |
| Trade station, second system | 52.3 | 1.3 | 50.6 |
| Refinery | 33.1 | 1.2 | 33.1 |
| Outpost | 18.0 | 6.5 | 18.0 |
| Cockpit | 15.1 | 8.7 | 15.0 |

- **The reported session.** Opening, dock, kill, launch, look back: 13.8, where the
  old build gave 0.6. A second kill in flight: 13.8. After a reload: 14.1.
- **A context loss during the restore** ends lit (13.8).
- **A second kill within a second** makes WebKit end the page itself, in the old
  build too. Safari's own reload after that was not tested.
- **An ordinary context loss** restores the sky and the lightmap and decodes nothing.
- A system rebuilt after a loss is lit, and so are both quality settings.
- The ship was placed for the look back, not flown.

## What the player sees

The clock is held and one line says "Restoring the picture…". The images were
back 0.8 to 1.1 s after the new context in three runs, and after 4.6 and 6 s in
two more, on a busy machine. The first frame followed within 2.5 s. The nebula
comes back about 3 s after that, over a plain sky.

## Graphics memory, not changed here

Measured in WebKit at an iPad Pro's size (2732 by 2048 pixels, quality high), in MB,
from the sizes the game asks for:

| | Start screen | Opening, first shot | Opening, docking | Docked |
| --- | --- | --- | --- | --- |
| Textures and targets | 260 | 314 | 442 | 628 |
| Depth and other buffers | 44 | 68 | 100 | 116 |
| Geometry | 27 | 27 | 156 | 173 |
| Decoded images also held | 12 | 12 | 54 | 76 |
| Total | 343 | 421 | 752 | 993 |

The biggest items when docked: three shipyard lightmaps (256), the two full-size
frame targets (85), eight shared surface images (64), the sky as a cube (48), four
half-size targets (43), the full-size depth buffers (43). All three
shipyard lightmaps are loaded, whichever yards the system has.
