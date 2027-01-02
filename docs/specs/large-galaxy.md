# One large galaxy: eight islands and the wild stars around them

Node: [#1846](https://github.com/jcfischer/seelite/issues/1846) · 2027-01-02
Status: **proposal until the principal approves it.** The reasons and the earlier
discussion are in [galaxy-expansion.md](../research/galaxy-expansion.md); this
document says what is built (its step A2).

## 1. What a pilot gets

- The 2,048 systems of today stay as they are, in eight inhabited islands.
- 63,488 wild stars surround them, which makes 65,536 in all. A wild star has no
  station.
- A pilot can fly from one island to another, jump by jump.
- A new game looks as it does today until the pilot finds the first star beyond the
  home island.

Encounters, finds, travellers and the alien story are not part of this step.

## 2. Decisions

"Agreed" marks what the principal said yes to before this document. The rest is
proposed here.

- **D1. Old addresses stay.** A system keeps its pair of galaxy 0 to 7 and index 0
  to 255. The wild is a ninth group, galaxy 8, with indices from 0. This replaces the
  single number `galaxy × 256 + system` of galaxy-expansion.md §3 and §14 (G3). §3
  gives the reason.
- **D2. The islands lie on a spiral (agreed), at the places in §4.** The places are
  the same in every world. The stars differ by seed.
- **D3. An empty margin of 4 light years surrounds each island.**
- **D4. Routes inside an island use that island's systems only,** for every ship and
  for a pilot who has not found a wild star. Once a pilot has, their own route planner
  may also use the wild stars they know.
- **D5. Wild systems keep bodies and lose settlements.** §5 lists what follows.
- **D6. The wild starts without raiders and other ships.** They come with the
  encounters of map #460, which can then decide who is out there and why.
- **D7. Wild stars carry catalogue numbers.** Names come with charting (O3 in
  galaxy-expansion.md).
- **D8. Unknown stars are not shown anywhere:** not on the chart, in the finder, in a
  route or in the sky. The sky of an island stays as it is today.
- **D9. Nobody is stranded without warning.** Before the first wild star can be
  reached, a jump that leaves too little fuel to go on is announced, and a star too
  cool to scoop says so. A pilot who still runs dry needs a way home (§7, Q3).

## 3. Addresses and saves

Names, ship fittings, cargo, standing and wreck contents are drawn from a hash of the
carrier key, and the key contains the system's index (`carrierKeySeed` in
`src/carrier-standing.ts`). Renumbering index 17 of galaxy 3 to 785 would redraw all of
them in seven of the eight galaxies. Saved shipments are replayed against the same
draws and would be refused. Keeping the pair avoids both.

- A save gains a ninth envelope for the wild. It is absent until the pilot reaches a
  wild star, so a save from before loads unchanged and keeps its hash.
- The wild envelope holds only what a wild system can have: visits, knowledge,
  discoveries, deposits and wrecks. It has no market, freight, police or shipments. Ships
  that outlast a visit arrive with the encounters of #460, which then extend the save.
- The world generator version does not move, because no existing system changes.
  The save version does, and older builds refuse the newer save as they do today.
- Checks for galaxy 0 to 7 and index 0 to 255 are written out in many files. They
  become one check in one module, which knows the size of each group.
- Postcard and `?system=` links keep working. A link to a wild star names group 8.
- For shared discoveries later (A3, M1), each first visit to a wild star is saved with
  the time. Who it was is the pilot of the save.

## 4. Where the stars are

Each island keeps its own coordinates. Its place in the galaxy is an offset that is
added only where two groups meet. Distances, danger and technology inside an island
therefore stay exactly as they are.

| Site | x, z (LY) | | Site | x, z (LY) |
|---|---|---|---|---|
| Home, galaxy 0 | 77, −16 | | Galaxy 5 | 99, −86 |
| Galaxy 1 | 46, 46 | | Galaxy 6 | 127, 33 |
| Galaxy 2 | −32, 45 | | Galaxy 7 | 21, 120 |
| Galaxy 3 | −69, −34 | | Ninth point | −119, 55 |
| Galaxy 4 | −8, −110 | | | |

The whole disc has the profile and flattening of an island, scaled to a radius of
156 LY. A wild star draws its place from its own seed and draws again while it falls
inside an island or its margin. Its seed also contains the world's **draw number**, which
is 0 unless the promise in §4.1 fails. The layout module finds that number once for
each world seed and passes it on. With it, one wild star can be generated without the
others. The number follows from the seed, so it is not saved.

### 4.1 Measurements

`bun scripts/measure-large-galaxy.ts margins | crossings | costs | parity`, over eight
world seeds. They cover this layout only.

**The margin.** Too wide a margin cuts islands off, because a 7 LY jump has to cross it.

| Margin | Islands cut off, of 64 | Systems per island with a wild star in reach | Home routes that the wild would shorten |
|---|---|---|---|
| 0 LY | 0 | 84 to 134 | 61 of 2,352 |
| 3 LY | 0 | 33 to 76 | 18 of 2,352 |
| **4 LY** | **0** | **19 to 54** | **9 of 2,352** |
| 5 LY | 0 | 9 to 35 | 6 of 2,352 |
| 7 LY | 5 | 0 to 13 | 0 of 2,352 |

**The crossings,** in fewest jumps from edge to edge, as a range over the seeds:

| | 7 LY jump range | 16 LY jump range |
|---|---|---|
| Along the spiral, first to last island | 4–7, 6–8, 7–11, 9–13, 12–17, 17–21, 19–22 | 2, 3, 3–4, 4, 5, 6, 7 |
| Galaxy 7 to the ninth point | 26–28 | 9–10 |
| From home to galaxies 1 to 7 | 4–7, 15–16, 18–21, 16–19, 5–9, 5–9, 21–22 | 2, 6, 7, 6, 2–3, 2, 7–8 |
| From home to the ninth point | 35–36 | 13 |

- The crossings grow along the spiral, as in the sketch the principal agreed to.
- Home has three near neighbours: galaxies 1, 5 and 6.
- Between 168 and 243 stars are out of reach at 7 LY. None are at 16 LY.
- These counts ignore fuel. A star that cannot be scooped makes a crossing longer.

**What the build promises:** every island can reach every other at 7 LY. A test checks it
over many seeds. If a world seed fails, the layout module raises its draw number by one
and places its wild stars again. All eight seeds above passed with the first draw.

**Cost** on an Apple M5 Pro: about 75 ms to place all stars and 60 ms to label every star with
its jump count at 7 LY, or 350 to 540 ms at 16 LY. All wild records take about 80 ms, but
the game generates single ones when it needs them.

## 5. What a wild system contains

A star, planets, moons and belts from today's generator. What has to change:

| Today | In a wild system |
|---|---|
| `generateStations` adds four kinds of station by separate rules | None of them runs |
| A rare field expects a refinery at its belt and throws without one (`src/asteroid-field.ts`) | The field is placed without the refinery |
| Charted fields follow the refinery's orbit, so a belt would be empty | A belt has fields of its own, uncharted until swept |
| One to four raiders by government, and none of the code asks for a station | None (D6) |
| One to three wrecks by government | None until #460 places them |
| The arrival panel targets the nearest station and stays empty without one | It targets the star |
| The start system is any rich and orderly system | It is chosen from galaxy 0, as today |
| A crime raises the pilot's legal heat even if nobody is there | Nothing is charged, because nobody can report it |

Jobs, traffic, freight, markets, distress answers, docking and music loop over the
stations and find none. That was read in the code and not run, so the build tests it.

Government, economy and technology have no meaning without people. The chart card of a
wild star shows its class, distance and whether it can be scooped.

## 6. Routes, chart and sky

- **Planner.** Today's compares every pair of systems and is estimated at 18 s for
  this size. A grid with a layered search gave the same jumps and distance as today's
  on 2,352 of 2,352 routes inside home islands.
- **Chart.** Three levels: **island**, which is today's chart; **region**, the known
  stars around the ship; and **galaxy**, with islands as areas and not as 256 points.
  The region and galaxy levels appear with the first wild star found. The finder's list
  stays beside each level, because crowded stars cannot be picked by pointing. Each
  level needs crowding limits of its own, and the principal approves the look.
- **Pointing at a star** checks every system in each frame today. Over all stars that
  would take about 21 ms by scaling, so it asks the grid instead.
- **Sky.** It receives the island's stars only. Inside the wild it needs a sky of its
  own, because the nearest known island may be far away. That look needs the
  principal's yes too.

## 7. Questions for the principal

- **Q1. Is the layout in §4 right?** The first crossing takes 4 to 7 jumps in a ship
  with a 7 LY range. Recommended: yes.
- **Q2. How does the first wild star appear?** Recommended: a sweep from a system at the
  island's edge finds the wild stars in jump range. A pilot can stumble on it, and the
  prospector of [#1845](https://github.com/jcfischer/seelite/issues/1845) can send them
  there. Alternative: only the prospector reveals it, which would lock the door until
  then and contradict §12.2 of the research document.
- **Q3. What happens to a pilot who runs dry in the wild?** I found no rescue in the
  game today. Recommended: a distress call brings a tanker that sells enough fuel for
  the way back, late and at a high price. Alternative: a slow refill of the jump tank,
  which is simpler and takes the tension out.
- **Q4. May the wild start empty of ships (D6)?** Recommended: yes.

## 8. Constraints this changes

In [map-1-constraints.md](../map-1-constraints.md), each needs the principal's ruling:

- **"Galaxies are a namespace, not a regeneration" (#6).** They stay separate groups
  with their own state and gain a place relative to each other.
- **"Reachability is a fact about the flown hull; connectivity is a fact about the
  galaxy" (#185).** It holds inside each island. Between islands, §4.1 states what is
  promised.
- **Chart and finder (#11).** They hold at every level of the chart.

One line there is out of date whatever is decided: since #51 every system has a planet
and a station, so "one system in ~700 generates unreachable" no longer holds.

## 9. Build order

Each step can be merged alone. Until B7, a pilot sees nothing new: B6 applies to wild
systems only, which cannot be reached before then.

- **B1 Planner.** Grid and layered search replace the pairwise planner. Same routes.
- **B2 One address check.** All written-out limits move to one module. Same behaviour.
- **B3 Layout.** Island places, wild stars and the promise of §4.1, as a module with
  tests and no caller in the game.
- **B4 Wild systems.** Contents without settlements, and every row of §5. Reached only
  by a test address.
- **B5 Saves.** The ninth envelope, with old saves loading unchanged.
- **B6 Fuel safety.** The warning, the cool-star message and the answer to Q3.
- **B7 Chart, sky and the first wild star.** The step a pilot sees. It carries the
  changelog sentence and needs the principal's eye. The words of B6 are approved with it.

B1, B2 and B3 do not depend on each other. B4 needs B2 and B3, B5 needs B4, and B7
needs all of them.
