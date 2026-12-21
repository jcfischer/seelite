# Visual improvements for Seelite

Design proposal and roadmap · 21 December 2026

**Start with one flight from daylight into a Coriolis berth.** From the courier
cockpit, the pilot should be able to judge the station's size, find the slot on
the shadowed face, see how deep the bay runs and watch its lamps pass across
the dashboard. The instruments must stay readable throughout the manoeuvre.

The proposed direction is grounded industrial science fiction. A pilot should
be able to tell how a machine was built, where people work and which parts see
the most use. Keep the distinctive silhouettes, working instruments and freedom
to approach from any angle.

This is a proposal. The [work graphs](../work-graph-maps.md) own decisions and
status. Rendering belongs on map #1. A change to what an observed event means
for the story belongs on #460. No performance estimates below have been measured.

## What to borrow from Deep Orbit

The [original prompt](https://github.com/Freesoul1982/deep-orbit-ghost-fleet-prompt/blob/main/DeepOrbit-Prompt.md)
describes eight generated art targets for an Unreal and Blender project. They
illustrate visual goals. They provide no evidence of frame rate or achieved
gameplay quality. Use the links for review and create original Seelite assets
under the [asset policy](../stack-and-assets.md).

| Reference | What makes the image work | Seelite application |
| --- | --- | --- |
| [Ghost Fleet](https://github.com/Freesoul1982/deep-orbit-ghost-fleet-prompt/blob/main/references/01-Ghost-Fleet.png) | Rings, structural bays and windows give three measures of size. The planet remains visible through the structure. | Preserve open gaps between girders. Let parallax reveal the distance between a gantry, its hull and the planet. |
| [Docking Approach](https://github.com/Freesoul1982/deep-orbit-ghost-fleet-prompt/blob/main/references/02-Docking-Approach.png) | A worn identification band surrounds a bright lip. Successive frames recede towards a warm work area. | Keep the rectangular slot and give the pilot a sequence of visible distances to fly through. |
| [Crew Airlock](https://github.com/Freesoul1982/deep-orbit-ghost-fleet-prompt/blob/main/references/03-Crew-Airlock.png) | Repeated door frames and patches of sunlight establish depth. A few ordinary objects suggest interrupted work. | Show a partly serviced panel or a parked maintenance cart outside the flight path. |
| [Data Core Recovery](https://github.com/Freesoul1982/deep-orbit-ghost-fleet-prompt/blob/main/references/04-Data-Core-Recovery.png) | Bright fins, dark mounting gaps and different metal finishes separate tightly packed parts. | Give machinery contact shadows and bevels where highlights can catch. |
| [Habitat Ring](https://github.com/Freesoul1982/deep-orbit-ghost-fleet-prompt/blob/main/references/05-Habitat-Ring.png) | A curved canopy, planted spaces and familiar objects establish habitation. | Try a narrow glazed garden visible from a passing ship where the station role warrants it. |
| [Cryogenic Archive](https://github.com/Freesoul1982/deep-orbit-ghost-fleet-prompt/blob/main/references/06-Cryogenic-Archive.png) <!-- glossary-ignore: Archive --> | A single open pod breaks a long repeated pattern. | Let one dark window bank or a replacement panel stand out against a regular facade. |
| [Hull Breach](https://github.com/Freesoul1982/deep-orbit-ghost-fleet-prompt/blob/main/references/07-Hull-Breach.png) | A dark torn edge frames a thin sunrise and a distant aurora. | Use negative space and a restrained planetary limb to separate near structure from orbit. |
| [Drone Upgrade](https://github.com/Freesoul1982/deep-orbit-ghost-fleet-prompt/blob/main/references/08-Drone-Upgrade.png) | A caged lamp lights tools, worn fixtures and instruments within reach. | Give cockpit light a visible source and wear a plausible cause. |

## Roadmap

Each phase answers one visual question. Compare each experiment with the last
accepted version and retain the original baseline for the combined review.
The order reflects how often the pilot sees the result and how cheaply we
expect to isolate its cause. Stop a line of work if the difference disappears
in normal flight.

### 0. Establish the flight

The [courier baseline replay](../../spikes/planetshine/replay.md) uses the live
game and a generated Coriolis. The two study pages below use fixed scenes.

Find an existing Coriolis station near a blue world and save the courier's
approach. If that combination is unavailable, use a real Coriolis approach
and a separate planet pass. Preserve system generation and orbital geometry.
Record the seed, body identifiers, simulation time, ship pose and velocity,
camera, field of view, controls and graphics settings needed for a replay.

Capture the five flights below on both quality settings. Identify the first
point at which scale, surface detail or orientation becomes hard to read.
Repeat the baseline to establish normal timing variation before comparing costs.

### 1. Test planetshine

The [standalone Coriolis spike](../../spikes/planetshine/README.md) lets
reviewers compare the same exterior with reflected light on and off. It
isolates the lighting question before a full flight comparison.

The [light rig](../../src/light-rig.ts) already supplies star-oriented
hemisphere lighting and a sky reflection environment. Try a broad contribution
from the planet's actual direction on the station. Estimate its strength from
apparent solid angle and illuminated phase, with a muted tint from the planet's
surface. Start with one nearby body and reuse an existing fill where possible.
Keep the approved Coriolis key and beacon settings fixed for comparison.

**Keep it if** the planet-facing panels separate from the dark recesses, the
light stays on the correct face as the pilot rolls, and the effect fades at
distance and over the night side. Check a warm world and deep space as controls.
Reject a uniform colour cast or illumination leaking into an enclosed berth.

### 2. Show how parts fit and how they wear

Start at the slot lip. Compare a contact-shadow pass with a separate material
pass so the benefit of each is visible.

- Bake occlusion at seams, mountings and overlaps. Use the
  [shipyard lightmaps](../../src/shipyard-flight.ts) as a precedent for fixed
  fixture light. Keep sunlight dynamic as the station rotates.
- Bevel edges large enough to catch a highlight at approach distance. Vary
  roughness between paint, exposed metal, seals and glass.
- Put scrapes on the lip, abrasion around latches, heat discolouration near
  exhausts and cleaner paint on repairs. Reuse the
  [shared industrial surface](../receipts/node-1222-shared-industrial-surface.md)
  and small masks before allocating unique textures.

**Keep it if** fittings look attached in both sun and shade, finishes remain
distinct during a fly-by and seams neither shimmer nor turn into black outlines.
Account for extra texture memory and first-load time even when frame time is flat.

### 3. Give the docking slot depth

Build on the [Coriolis scale detail](../receipts/node-1142-coriolis-scale-detail.md)
and [station interiors](../receipts/node-843-station-interiors-codex.md).
From far out, preserve the silhouette and red and green navigation cues.
At middle distance, reveal an identification band, wall thickness and service
galleries. Up close, alternate recessed frames with pools of light from visible
fixtures. Leave a clear sightline to the assigned berth wherever geometry allows.

Use existing detail levels and batch repeated fittings. Keep additions clear
of the collision envelope. Preserve the real slot dimensions, clearance rules,
roll cues and beacon colours. Decorative lights must never suggest permission
to dock or point to an unavailable berth.

**Keep it if** a pilot can distinguish the entrance, tunnel and destination
from an oblique approach and sees no sudden change in silhouette or brightness
while crossing a detail boundary.

### 4. Carry the outside light into the cockpit

The [courier cockpit spike](../../spikes/cockpit-planetshine/README.md)
isolates planetshine during a roll. Use the fixed instrument readings to
compare reflected light on the surrounding metalwork.

Use the [cabin pass](../../src/cabin-pass.ts) to carry the changing direction
and intensity of exterior light into the courier. Test sunlight on a strut,
planetshine beneath the windscreen and a passing bay lamp on a bezel. Compare
subtle instrument spill and polished controls separately. Try canopy reflections
last, only at grazing angles.

**Keep it if** the cabin and world agree during a roll and at the threshold.
Read the docking figures against both bright sky and dark interior. Drop any
reflection that obscures a target or competes with a display.

**First decision point.** Review the entire courier flight before expanding
to another hull or station. Record which changes earned their cost, which need
another pass and which to drop. A successful lighting study can stand alone.

### 5. Extend the strongest results

| Follow-up | First comparison | Reason to expand |
| --- | --- | --- |
| Planetary depth | Inspect the [existing limb and cloud shadows](../../src/planet-shaders.ts) in motion. Try one change to cloud separation, terminator softness or ocean glint at a time. | The planet gains depth without a crawling horizon, a glowing night side or a visible resolution transition. |
| Structural scale | Apply the far silhouette, middle structure and close fittings test to a shipyard. Compare an open truss with a solid detailed panel. | Relative motion makes size easier to judge and fine parts remain stable. |
| Hull identity | Contrast the courier with a miner using seals, panel finishes, maintenance labels and wear around frequently used controls. | Pilots can distinguish the workspaces while reading the same instruments easily. |
| Evidence of activity | Try one repair, dark habitation block or service tug at a station. Reserve damage and emergency signals for states the game supports. | Pilots can describe what happened without mistaking scenery for an actionable signal. |

Leave auroras, inhabited night lights and glazed gardens for a later study.
Use them selectively where the world or station supports the detail.

## How to judge the result

Review uninterrupted motion through the normal player camera alongside the
[canonical views](../verification.md). A close-up can diagnose a flaw. The
decision belongs to the view the pilot actually flies.

| Repeatable flight | Watch for |
| --- | --- |
| Orbit the sunlit station | Highlights move across materials. Shadows remain anchored. Open structures reveal layers. |
| Approach the shadowed face | Planetshine reveals form. Navigation lights remain unmistakable against the hull. |
| Fly through the slot to the berth | The threshold has thickness. Lighting changes smoothly. The flight path stays legible. |
| Roll above a planet | The limb stays stable and light moves consistently across the cabin and exterior. |
| Make a close, safe hull pass | Seams, markings and rails hold together without texture swimming, flicker or sudden detail changes. |

### Browser performance and review record

Use the same browser, hardware GPU, viewport, pixel ratio, route and lighting
for each pair. Compare high against high and low against low. Declare which
quality setting pays for each expensive effect and check live switching.
Preserve navigation and instrument cues on both.

| Record per experiment | Evidence to retain |
| --- | --- |
| Visual change | Base and candidate revisions, reference link, matched views, flight clip and the moment the difference is visible |
| Runtime | Median and 95th-percentile frame times, GPU timings where available, draw calls and visible triangles |
| Loading and memory | Added transfer bytes, cold-load time and estimated resident texture memory, with estimates labelled |
| Decision | Keep, revise or drop, the reason, remaining defects and the principal's visual verdict |

Set the acceptable performance change from the baseline and the applicable
map decision before adopting an effect. Prefer baked static detail, shared
textures and bounded local lighting. Defer real-time global illumination,
per-lamp shadow maps, full-screen reflections and volumetric fog. Avoid lens
dirt, heavy bloom and blur that hide detail or interfere with flying.

Keep captures and logs outside the repository. Follow the
[model integration SOP](../model-integration-sop.md) for approved assets and
the [repository verification rules](../../CLAUDE.md) for implementation.
Motion comparisons supplement the canonical view set and the principal's
visual approval.
