# One large galaxy: 64k stars, eight inhabited islands and a wild frontier

Author: Ivy · 2026-12-23
Status: **proposal**, not a game contract. The principal liked the eight-islands
layout (§3) on 2026-12-23. Everything else is a candidate until a node closes on
it, and no constraint changes through this document.

Question: what follows, technically and for play, from replacing the eight
separate galaxies with one galaxy of 64k or 256k stars that is mostly uncharted
and uninhabited, and could that galaxy be shared by many players?

## 1. Recommendation

- Build **65,536 stars**, not 262,144.
- Keep today's 2,048 systems as **eight inhabited islands** and surround them
  with about 63,000 wild stars.
- Start with only the home island known. The other seven are rumours.
- Prototype one expedition before building the scale.
- For other players, start with shared traces (M1). A persistent MMO (M3) is a
  different project.

## 2. Measurements

Method: a scratch copy of `src/`, world seed 1, bun on an Apple M5 Pro. The
cluster was scaled by the cube root of the star count, which holds today's
density profile and mean density. It is one seed and one large cluster; the
eight-islands layout itself has not been generated or measured.

| | 64k | 256k |
|---|---|---|
| In-plane radius (24.53 LY today) | 156 LY | 247 LY |
| Generate all positions | 47 ms | 196 ms |
| Generate all records | 101 ms | 461 ms |
| Neighbour lists at 7 LY, with a spatial grid | 0.4 s | 2.2 s |
| Current route planner, extrapolated | ~18 s | ~280 s |
| Stars outside the largest 7 LY component | 226 | 627 |
| Jumps from the centre, median / maximum | 20 / 39 | 31 / 57 |
| Systems within 10 jumps of the centre | 6,118 | 6,803 |
| Systems that share a name | 41% | 61% |

The route-planner row extrapolates quadratically from 1.1 s measured at 16,384
stars.

**Why not 256k:** ten jumps reach about the same number of stars in both, so the
larger galaxy mostly adds distance.

## 3. The eight islands

Today the world is eight galaxies of 256 systems. Each is a cluster about 49 LY
across, with a safe core and a lawless rim. They are namespaces with no position
relative to each other.

The proposal places all eight in one space about 312 LY across and fills the
space around them with wild stars.

```text
  .  .   .  .   .  .  .   .  .
 .  (2)  .   .  (3)   .  .   .
   .   .   .  .   .   .  (4)
 . (8)  .  .  (1) .  .   .  .     (n) inhabited island, 256 systems
  .   .  .  .   .   .  .  (5)      .  wild, uncharted stars
 .  .  (7)  .  .  (6)  .   .  .
   .  .   .  .   .   .   .  .
```

- **Inside an island** the game plays as it does now: stations, trade, police,
  raiders and traffic.
- **Between islands** there are no stations. A pilot refuels by scooping from
  stars and sees only what has been charted.
- **Distance:** with island 1 in the centre and the others about 100 LY out, the
  gap from edge to edge is about 50 LY. That is at least 8 jumps in a 7 LY hull
  and at least 4 in a 16 LY hull, and more in practice because stars do not line
  up. The 100 LY spacing is an illustration, not a decision.
- **Share:** the islands hold about 3% of all stars.

Why this and not one continuous inhabited region:

1. **Existing worlds survive.** A system keeps its name, planets, stations and
   island neighbours. Its address becomes one number,
   `galaxy × 256 + system`, so galaxy 3, system 17 becomes 785, and a save can
   be migrated.
2. **Exploration gets a destination:** another civilisation on the far side.
3. **Each island can have its own character** in goods, prices or politics. That
   is new work, because all eight follow one set of generation rules today.

Drawbacks: eight similar round clusters may look artificial on the chart, and
the fiction needs a reason for eight separate settlements. Lost contact after an
early wave of settlement is one candidate, and it could carry the Rama story.

## 4. Technical findings

Storage is not the obstacle. The save already holds only what differs from the
seeded baseline (`docs/specs/persistent-world-state.md` §1). The work is in code
that assumes 256 systems.

- **F1 Connectivity.** `layoutGalaxy` (`src/galaxy.ts:563`) re-rolls a whole
  galaxy until every star is reachable at 7 LY. At 64k that would practically
  never succeed. Guarantee it inside each island only, and state what is
  promised about crossings.
- **F2 Routing.** `jumpGraph` (`src/galaxy-route.ts:113`) compares all pairs, and
  `relaxFrom` (`src/galaxy-route.ts:175`) selects by linear scan. Both need
  replacing, with a spatial grid and a heap.
- **F3 Record generation.** `generateGalaxy` (`src/galaxy.ts:717`) rebuilds every
  record on each call, and save parsing and sweeps call it. Those callers should
  generate single systems.
- **F4 Uninhabited systems do not exist.** Every system gets a trade station
  (`src/system.ts:897`). Jobs, raiders, traffic and arrival need a "no
  settlement" case. This is probably the widest logic change.
- **F5 The chart.** Desktop crowding is already about 50% at 256 stars
  (`docs/specs/galaxy-generation.md` §2). It needs region, cluster and local
  levels. This is the largest UI job, and it needs the principal's eye.
- **F6 Names.** Wild stars should carry catalogue numbers until someone names
  them, because generated names repeat too often at this scale.
- **F7 Saves and links.** The 256 limit is hard-coded in `isSystemIndex`
  (`src/world-state.ts:1756`) and `POSTCARD_SYSTEMS` (`src/postcard.ts:106`).
  Old postcard links need the same address conversion or a refusal.

Hauler routes inside an island should not change, because a destination needs a
station (`docs/specs/inter-system-traffic.md` §2). This is reasoned from the
spec, not tested.

## 5. Gameplay

The base exists: fuel scoops, extra tanks, the sweep scanner, rare-field
discovery, derelicts, and leads with an age and a source.
[Depth and replayability](depth-and-replayability.md) already proposes sorties
(its O3), intelligence as cargo (O7), something to find in every system (O8) and
relay buoys (O13). A wild frontier gives all four a place. The codes below are
this document's own.

- **O1 Expeditions.** Fuel, hull heat, ammunition and hold space become one plan,
  with no dock to reset them.
- **O2 Charting.** A wild star shows its position and class until it is scanned.
  Survey data sells at a station, and unsold data is lost on death.
- **O3 Naming.** The first pilot to chart a system names it.
- **O4 Crossings.** Reaching another island is a long journey with real price
  differences at the end. Rare goods and long-haul couriers follow.
- **O5 Outposts.** Pilots deploy fuel caches and relay buoys, and later sponsor a
  station that extends inhabited space. The earlier proposal ruled out owning
  stations, so sponsoring has to stay short of ownership or reopen that.
- **O6 Deep mysteries.** Rama, lost expeditions and ancient signals get
  somewhere remote to be.

Finding the second island would be a major moment in the game.

## 6. Multiplayer

It is possible, and part of the design helps: a seeded world, positions that are
functions of the clock, sparse saved changes, and a `src/sim.ts` that runs
without a renderer.

| Stage | What players get | Size of change |
|---|---|---|
| **M1 Shared traces** | Everyone's discoveries, names, wrecks and beacons; players never meet | **Small to medium.** A small API and database. Flight is untouched and offline play still works. |
| **M2 Presence** | See and talk to pilots in the same system, fly together, fight raiders together | **Large.** A live server per occupied system, one shared clock, one owner for raiders and traffic. |
| **M3 Persistent MMO** | Shared economy, PvP, player stations | **Close to a rewrite** of everything except generation, flight maths and rendering. |

- **F8 Clock.** Each save has its own `gameTime`, and pausing holds it. M2 needs
  one clock that never stops.
- **F9 Authority.** The browser decides trades, kills and saves. M3 has to move
  those to a server, or cheating is trivial.
- **F10 Code structure.** The `Game` class in `src/main.ts` runs to about 23,000
  lines and mixes game rules with rendering. M2 needs them separated first.
- **F11 PvP.** At 2 km/s, 100 ms of delay moves a ship 200 m, and the raider's hit
  sphere has a 32 m radius (`docs/specs/combat-model.md` §2.1). PvP needs lag
  compensation or different weapons. Co-op is more forgiving.
- **F12 Population.** Across 64k stars, players would rarely meet. Shared traces
  suit a huge galaxy better than live presence does.
- **F13 Constraints.** Every stage conflicts with "no backend" and "no runtime
  network requests" in [map-1-constraints.md](../map-1-constraints.md), so each
  needs a ruling. M2 and M3 also bring running costs, moderation and account
  data.

## 7. Risks

- **R1 Emptiness** is the main risk. 63,000 generated systems are dull if the
  tenth looks like the third. What a pilot finds has to come before the scale.
- **R2 Stranding.** A pilot without a scoop can run dry between islands. The game
  needs a "last fuel" warning and a rescue.
- **R3 Migration.** The change touches system identity, so it needs a save and
  generator version bump and a tested migration for every galaxy index.

## 8. Order of work

- **A1** Prototype one 20-jump expedition with about 200 wild systems. Continue
  only if the principal wants to fly a second one.
- **A2** Build the 64k galaxy: settlement flag, routing, chart, save migration.
- **A3** Record each discovery from the start as who, what and when, so that M1
  can be added without another migration.
- **A4** Decide on M1 once the single-player frontier is fun.

A1 and the fiction belong to map #460. Layout, routing, chart and saves belong to
map #1.

## 9. Open questions

- **Q1** Is the appeal of multiplayer *meeting* people, or *living in a galaxy
  others have touched*? The second needs only M1.
- **Q2** Where do the islands sit, and how hard should the first crossing be?
- **Q3** Why are there eight settlements, and what do people on one know about the
  others?
- **Q4** What becomes of the Galactic Hyperdrive, which exists to change galaxy?
- **Q5** Which finds make a wild system worth stopping in?
