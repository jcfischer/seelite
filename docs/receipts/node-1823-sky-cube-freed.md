# A new sky frees the cube of the sky before it

three.js draws the sky picture from a cube that it makes itself, and frees that
cube when the picture's texture is disposed of. `bakeSky` disposed of the
nebula's render target but not of the target's texture, so every new sky left a
cube of 48 MB and depth buffers of 24 MB behind until the browser collected
garbage.

`bakeSky` now always disposes of the sky's texture, and then of the target.

Evidence is in `seelite-looks/1823/`.

## The ways a sky is replaced

`scripts/probe-sky-cube.mjs` counts the sky cubes that the WebGL context holds.

| | Before | After |
| --- | --- | --- |
| Start | 1 | 1 |
| After one, two and three jumps | 2, 3, 4 | 1, 1, 1 |
| A fourth jump, with the quality changed during the bake | 5 | 1 |
| Quality changed after the bake | 5 | 1 |
| After a first and a second restored context | 1, 1 | 1, 1 |
| A jump after the restore | 2 | 1 |

These jumps skip the charge. Node #1663 then began to prepare the next sky during
the charge, so the probe now also makes one charged jump. It arrives under the
prepared sky and holds 1 cube. That row was not run without the fix.

Each cube has six depth buffers, and they follow the same numbers. A change of
quality alone never added a cube: it keeps the sky it has. A restored context did
not add one either, because the old cubes went with the lost context. So this
fault grew with the jumps between two losses, not with the losses.

## Graphics memory over five jumps

WebKit on a Mac at an iPad Pro's size, seed 47, quality high, in MB, by the same
method as `node-1793-lost-picture.md`. Both builds are from the same commit of
`main`, without the change of node #1804.

| System | 248 (start) | 21 | 0 | 43 | 23 | 21 |
| --- | --- | --- | --- | --- | --- | --- |
| Before | 664 | 791 | 916 | 963 | 1049 | 1121 |
| After | 664 | 719 | 772 | 747 | 761 | 761 |

The figures before are an upper bound. The counter keeps the old cubes alive, and
in the game the browser may collect them earlier, at a time nobody controls.

System 21 is in the list twice and holds 42 MB more on the second visit: 26 MB of
geometry and 16 MB of textures. The build before shows the same extra on top of
its four more sky cubes. Where it comes from was not traced.

## The look

The look does not change. At the start, after three jumps and after a change of
quality, these are equal byte for byte on both builds: the nebula picture, the
reflection map that lights ships and stations, and the sky drawn from its cube in
four directions. The sky after a restored context was not compared this way; it
comes from the same `bakeSky`.

## Other textures that three.js may turn into a cube

three.js r170 does this for a scene background, a scene environment and a
material's `envMap`, when the texture has an equirectangular mapping, or a cube
mapping on a standard material or a blurred background.

- The plain sky, a `DataTexture` that is shown until the nebula is ready, was
  already disposed of as a texture. Its small cube is freed.
- `scene.environment` is always a finished reflection map, which three.js uses
  as it is.
- No material in `src/` sets an `envMap`.
- `model-viewer.ts` and `courier-cockpit-viewer.ts` use finished reflection maps
  and plain colours.

No other place has the fault.

## Not tested

The iPad. That this fault causes the lost picture there is not proven.
