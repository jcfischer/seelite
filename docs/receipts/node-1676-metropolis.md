# Orbital Metropolis in flight

The approved [finish 15 study](https://github.com/jcfischer/seelite/pull/972)
at `5c24f683` supplies the four radial districts, spine, enclosed galleries and
two outward wheels. This integration uses the same station builder in flight
and in the model viewer. When it is the home station, boot waits for the same
industrial surface image as the Blender stations. The existing registry loads
it once. On later arrivals the generated plating covers the load. The city
adds no new asset file. The game generates the window lights.
The study's painted maps, display traffic and dummy docking recess stay out.

## Where to fly

Trade F replaces a modular Assembly when the system is rich industrial and
has a displayed technology level of at least 13. It draws no additional random
number. Seed 1, galaxy 0, system 141 is Alaqu. Seed 66 starts at a Metropolis.
The placement rule is a first proposal for the approved wealthy-world scope.
The assembly seed chooses the 42 districts. Growth during play, payments and
saved growth state remain outside this change.

## Dock and collision

The study uses metres and faces +Z. The flight builder converts once to
kilometres before station normalisation. The backbone moves 240 m aft and
district spacing increases from 365 m to 430 m to clear the rotating bay.
At 365 m the static boxes crossed the bay sweep on assembly seed 2.
Trade D and F share the rotating hub, fittings, 120 × 70 m slot at +428 m,
berths and lights. The backbone stays fixed. Wheel angles are functions of
the game clock at +0.025 and −0.035 radians per second about the outward axes.

The sim reads the same plan without Three.js. Static boxes enclose the
districts and bearings. Each wheel has a frame turning about its own centre.
Its segmented rim, hub and eight spokes use the same game clock as the mesh.
The gaps are open to flight. The dock turns in a separate frame. The existing station tests sample the opening and check the drawn
vertices against the proxy with the repository's 60 m budget. The measured
reach at the reference build is 3.478 km against a 3.65 km limit.

## Verification

The canonical views are `metropolis-approach` and `metropolis-flank`.
The docking probe adds seed 66 to its generated berth and launch cases.
The station keeps the silhouette at every detail level and uses the game's
full-detail window and fixture policy. The static districts batch by material
and each wheel turns independently. Only the affected views are requested.
The PR records browser results, review and any pending visual decision.

On `8eb0e8af`, 566 affected tests in 22 files passed, including generated
placement, geometry, lighting, berth entry and launch. Three ray-based tests
now allow 30 seconds for the larger set of layouts. Their assertions and
seed sets are intact. Formatting, lint, the comment baseline and build
passed, including the 25 MiB per-file check. Across the eight galaxies of
world seed 1, seven of 2,048 trade stations qualified.

## Close flight inspection

A close pass showed the drum skin and two full-depth trim rings sharing
both cylindrical surfaces. Each edge now carries a short raised lip.
A geometry test counts one set of side faces across the middle of each
drum, inside and out. The stationary support lattice is built once per deck
pair. A turned district's annex stays upright, so its collision box keeps
the same 45 m offset. The thinnest proxy primitive measures 5 m. That is
an exact dimension, separate from the 60 m containment check.

The armour uses the Blender Wheel’s industrial surface over the trade wear
and normal maps. Raised panels and louvres break up the curved outer wall.
The service panels use a cached 512 × 512 RGBA colour tile.
Its fasteners, vent slots and painted maintenance strips follow the same
plate layout as the wear and seam textures. At 200 m per tile the finish
has a consistent scale on the box fittings, drums and wheel hubs.

Flight bloom uses three standard deviations from centre to last sample
at each scale. The shader already normalises by total weight. The outer
tap falls to about 1.1% of the centre on each axis, with the same fetch
count, threshold and exposure. The change affects all flight highlights,
including stars. The star sprite also uses ordered smoothstep edges.

The Courier clears all eight gaps on both wheels in both directions at
three phases. A route blocked by a spoke opens 22.5 degrees later.
In seed 66 the world step carries the Courier 800 m at 200 m/s through
each moving wheel without an impact or overlap recovery. The hub, rim
and spokes still stop direct crossings.
