# One large galaxy: 64k stars, eight inhabited islands and a wild frontier

Author: Ivy · 2026-12-23
Status: **proposal**, not a game contract. The principal liked the eight-islands
layout (§3) on 2026-12-23, and §10 marks what they agreed to in the discussion
that followed. Everything is a candidate until a node closes on it, and no
constraint changes through this document.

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
  up. The 100 LY spacing is an illustration; §12 has the chosen layout.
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

- **A1** Prototype one 20-jump expedition with about 200 wild systems: one trail,
  about five roadside encounters and plenty of quiet (§10). **Done** (#1568): the
  principal flew it on 2026-12-23 and judged that the idea would work (§11).
- **A2** Build the 64k galaxy: settlement flag, routing, chart, save migration.
  It waited for #1449 (Q22), which is done. What is built is proposed in
  [large-galaxy.md](../specs/large-galaxy.md) (#1846), which replaces the address
  rule of §3 and §14 (G3).
- **A3** Record each discovery from the start as who, what and when, so that M1
  can be added without another migration.
- **A4** Decide on M1 once the single-player frontier is fun.

A1 and the fiction belong to map #460. Layout, routing, chart and saves belong to
map #1.

## 9. Open questions

- **Q1** Is the appeal of multiplayer *meeting* people, or *living in a galaxy
  others have touched*? The second needs only M1.
- **Q2** Where do the islands sit, and how hard should the first crossing be?
  Answered in §12: a spiral, and the wider galaxy unfolds over time. The length of
  the first crossing is still open.
- **Q3** What do people on one island know about the others? (Why there are eight
  is answered in §10.4.)
- **Q4** What becomes of the Galactic Hyperdrive, which exists to change galaxy?
  Answered on 2026-12-23: it is removed, and a long-range tank takes its place on
  rung 5 of the exploration ladder. What the tank does is Q23.
- **Q5** Which finds make a wild system worth stopping in? §10 is the working
  answer. A1 supports the travel and the finding, and shows that an encounter
  needs something to do (§11).
- **Q22** Should the 64k galaxy wait for the freight records of #1449? Answered on
  2026-12-24: yes, so that saves are migrated once (§14, G5).
- **Q23** What does the long-range tank do? Answered on 2026-12-24: it is good for
  two to three jumps without scooping. It adds fuel and does not lengthen a single
  jump. Ordinary tanks can already do this by filling every slot that takes one, so
  the proposal is that this one does it from a single slot (#1579).

## 10. What makes a pilot stop

From the discussion of Q5 on 2026-12-23. **Agreed** marks what the principal said
yes to. The rest is Ivy's proposal.

### 10.1 What pulls a pilot onward

- **Agreed (Q6):** curiosity leads, and survival supplies the tension.
- **Agreed (Q7):** hints are reliable. They are true but vague: a signal always
  means something, though not always something good.
- **The principal's evidence (Q8):** in GTA VI they stop for small, weird
  situations, such as a lorry with protesters around it, a van stuck in mud, or a
  car crash with someone shouting. They also enjoy strolling and looking. Calls
  and messages drive the story, and leisure is rewarded too.

What those situations share: they are already in progress, they have people in
them, they are understood at a glance, and they can be passed by.

### 10.2 Pacing

- **P1 Story comes to the pilot.** Messages grow older with distance and finally
  stop. Reaching a relay brings them all in at once.
- **P2 Encounters cross the path.** Small, odd and optional. Many are complete in
  two minutes; some lead somewhere.
- **P3 Quiet is rewarded.** A beautiful place, music, and a chart entry or
  postcard with the pilot's name, with nothing telling them to hurry.

Cruise is too fast to notice anything through the canopy, so **radio is the
roadside**: the pilot overhears a scrap of talk, a marker appears, and they drop
out of cruise or carry on. Scooping fuel is the other natural moment.

Candidate encounters: a hauler without the fuel to leave, venting heat beside a
star; three ships around a fourth, arguing on open radio; fresh wreckage and a pod
whose pilot insists it was no accident.

Candidate finds: a lost ship with a log (**O7**), a trail that points to another
star (**O8**), a refuge such as an old cache (**O9**), a rich field in a dangerous
place (**O10**), a stranded pilot (**O11**) and an ancient object (**O12**). A1
needs only O7, O8 and O9 beside its encounters. A find in about 1 system in 6 is a
starting guess to test.

### 10.3 Distance

**Agreed (Q9):** the wild has no settlements but a few travellers, who thin out
with distance.

| Zone | Who is there | Alien presence |
|---|---|---|
| **Z1 Island rim** | Prospectors, smugglers, patrols | Rumours, and relics of doubtful origin for sale |
| **Z2 Near wild** | A few travellers, fresh wrecks | A signal that matches no ship |
| **Z3 Deep wild** | Rarely anyone, mostly old logs | Artefacts, some still working |
| **Z4 The far dark** | Nobody | Things that react to the pilot |

### 10.4 The hidden network

**Agreed (Q10):** the eight islands sit on an old alien network. The first
settlers found that long-range communication worked in those places and nowhere
else, and never learned why. This builds on the premise in #338 that humanity may
be using channels somebody else maintains.

**Agreed (Q11):** the pattern has a ninth point with no settlement, and something
is there.

- A pilot who charts enough artefacts sees the lines on their own chart, and the
  lines run through home. No cutscene states it.
- Messages fade in the wild because the pilot is leaving the network. A place in
  deep space where they return is a clue.
- Island and artefact positions therefore have to be designed together.

Proposed rules for everything alien:

- **D1 Never explained.** A pilot can observe what an artefact does. The game
  never says what it is for, and travellers' theories contradict each other.
- **D2 The builders are indifferent.** They do not trade, fight or give missions.
- **D3 Rules a pilot can learn.** For example, an artefact pulses toward the next
  one. Nobody says so.

### 10.5 Two mysteries that look like one

**The principal's direction:** Rama is not the end of everything. It stands for
something big and unexplainable. In the first *Alien* film the crew find a wrecked
alien ship and a creature, and the realisation that these are different things
comes only later. That structure is the inspiration; no franchise canon enters the
game (#460).

Proposed form:

- There are **two separate alien presences**: the builders of the network, and
  something else that came upon it.
- **Agreed (Q12):** the second presence is still active, and rarely met. An
  artefact that pulsed on the last visit is silent on the next, and nothing
  explains it. It is never an ordinary enemy to shoot.
- Pilots, travellers and the game's own chart labels treat every find as one kind
  of thing, "relics".
- The two follow **different rules**. Builder artefacts pulse toward the next one.
  At some sites the pulse is cut off, and the damage follows its own pattern.
- The evidence for two is present from the first finds, so a pilot who works it
  out can go back over the chart and see that it was always there.
- The game never announces it. The pilot can re-label finds on their own chart.
- Rama may belong to either, or to neither. The ninth point need not be about
  Rama.

### 10.6 The long arc

**The principal's direction:** *Babylon 5* is a second inspiration, for its
planned five-year arc and for two old races whose conflict catches the younger
ones in between. As with *Alien*, only the structure is borrowed (#460).

Proposed form: one presence maintains the network and the other severs it. People
live on the network, so they are in the way. A pilot's understanding moves through
five stages:

1. **Relics.** Old alien things are out there, and some are worth money.
2. **A network.** The relics are connected, and home is on it.
3. **Two presences.** Something is cutting the network.
4. **Caught between.** An island loses its long-range communication. Prices,
   traffic and jobs change, and people disagree about whether to restore it.
5. **Neither side is ours.** The network was never built for people, and the
   presence that cuts it may have a reason.

- The stages follow what the pilot has found, not a calendar.
- The large conflict reaches the pilot through ordinary work: a shortage, a
  rescue, a courier run to an island that has gone quiet.
- Neither presence is good or evil, and a pilot cannot enlist with either. D2
  still holds: they are indifferent to people, not to each other.
- The choices are about people: whom to help, what to report, what to repair.

### 10.7 Small nudges

**Agreed (Q13):** a pilot cannot settle the conflict. They can influence what
becomes of an island, and they change the galaxy only in small nudges.

Proposed form:

- An island that has gone silent leans toward one of three outcomes: it is
  **reconnected**, it **learns to live without the network**, or it is
  **abandoned**.
- No screen offers that choice. Ordinary work moves the balance: parts delivered,
  people carried out, a relay repaired, a report handed to one person rather than
  another.
- One job never decides it, and the pilot sees the effect in the world: traffic,
  prices, lit or dark stations, what people say on the radio.
- **Agreed (Q14):** an island drifts slowly without the pilot and stops short of
  the end. A neglected island gets darker and quieter, and is abandoned only if
  the pilot's own actions push it there.
- The outcome stays in that pilot's galaxy.
- Each nudge is a small saved fact, in the manner of the sparse overlay in
  `docs/specs/persistent-world-state.md`. An abandoned island must still leave
  every pilot able to refuel and get away.

The story stays optional, as #460 requires: a pilot who ignores all of it still
has a complete sandbox.

## 11. What the prototype taught

The principal flew the A1 prototype (#1568) from the starting station to its
ending on 2026-12-23. **Verdict:** the idea would work, and the experiment does
not need repeating as long as the script is fixed. The branch
`prototype/expedition-a1` is throwaway code and is not merged.

### 11.1 What worked

- Jumping, scooping and finding things carried the flight.
- An unscripted flyby of a ringed planet was a pleasure in itself, which supports
  the quiet in §10.2.

### 11.2 What the real version must do

- **L1: Never strand a pilot without saying why.** Some stars were too cold to
  scoop, and the principal ran dry at the first one. One caption had said so; a
  failed scoop said nothing. Warn before the jump, plan the route on the fuel
  aboard, and say at the star why it gives none.
- **L2: Keep the course.** A reload dropped it, and the offer to chart the star
  hid the offer to set it again.
- **L3: Make each thing in a scene real.** The ships shared one marker, could not
  be targeted one by one, and ignored gunfire. A pilot will try to target, scan
  and shoot whatever they find, and people must react.
- **L4: Give an encounter something to do.** Answering a question with one of two
  replies was not enough. The ship should have a part to play, such as towing,
  lighting or delivering.
- **L5: Write plainly.** The principal found the narration very confusing and
  written like an AI. The rules in §11.3 follow from that.

A scripted pilot found none of these. It steered the ship directly and always
filled its tank, so a scripted run proves a trail is possible and not that it is
clear.

### 11.3 Rules for the script

Proposed, from rereading the prototype's script after that criticism:

- **S1: Introduce people.** Say who is speaking and what they do, and use one name
  for each person throughout. The prototype labelled its crew by surname while
  they called each other by first name.
- **S2: Few voices at once.** One story per expedition. Logs, live radio, hints
  and system messages must look or sound different from each other.
- **S3: People sound different.** No shared style of short, odd lines that each
  end in a punchline.
- **S4: Say what is happening first.** A pilot should understand a situation
  within about ten seconds. A detail may be strange only once the facts are clear.
- **S5: A vague hint is still useful.** It may leave out the answer, but it says
  what kind of thing is there and why it might matter. This narrows Q7.
- **S6: The principal edits the script before it is built.**

The same flight showed that the ships' sizes do not read against each other. That
is #1572 on map #1.

## 12. Where the islands sit

From the discussion of Q2 on 2026-12-23.

### 12.1 A spiral

**Agreed (Q2a):** the islands lie on a spiral that winds outward from home, and
the ninth point is its next step.

Fewest jumps from edge to edge at 7 LY, on the 64k benchmark cluster of §2:

| Layout | Home to the other seven | Home to the ninth point |
|---|---|---|
| Ring of eight, ninth in the centre | 13, 14, 27, 29, 37, 38, 41 | 16 |
| Home in the centre, seven around it | 10 or 11 for each | 18 |
| **Spiral** | 6, 6, 6, 16, 16, 19, 20 | 27 |

Followed in order, the spiral's crossings take 6, 7, 9, 12, 14, 16 and 17 jumps,
then 21 to the ninth point. This is one seed and a sketch that needs tuning. It
ignores fuel, and it treats each island as a region of the benchmark cluster.

- **It hides itself.** Home has three near neighbours, so the chart looks
  irregular until the islands are linked in the right order.
- **The artefacts give the order.** Each pulses toward the next (D3 in §10.4).
- **The ninth point can be worked out** from the other eight.

### 12.2 It unfolds

**Agreed (Q2b):** the wider galaxy unfolds over time. A pilot explores the first
cluster before even imagining that they can go further.

Proposed form:

- **U1 The cluster is the world.** A new game looks as it does today. The chart
  ends at the rim, and nothing on it says that it ends.
- **U2 Something does not fit.** Goods nobody nearby makes, an old log naming a
  star that is not on the chart, a prospector at the rim who came from the wrong
  direction.
- **U3 The first step out.** A star beyond the rim can be charted and visited, and
  the pilot comes home again.
- **U4 The crossing.** Another island turns from a rumour into a destination.

**Agreed (Q15):** the first hint that there is more comes from a person, someone
who arrived from the wrong direction. That needs a better way to talk to people
than today's Comms console, so communication has to be redesigned first.

The stages follow what the pilot has done, not a calendar. Nothing is locked: a
pilot who flies past the rim early simply finds stars there.

The length of the first crossing is left open. It is easier to judge once a pilot
has lived in the home cluster for a while; the spiral's first gap is 6 jumps.

### 12.3 Left for later

- **Q2c** Whether every player gets the same pattern matters only once there are
  other players. It returns with M1.

## 13. Talking to people

From the discussion on 2026-12-23. Today's Comms console is a status page and a
log: the only call a pilot can make is a docking request, and they can answer
nobody. The person who gives the first hint (§12.2) needs more than that.

- **Agreed (Q16):** a pilot can hail every ship, and different ships have
  different things to say, like the characters in a role-playing game.
- **Agreed (Q17):** the game keeps running during a conversation.
- **Agreed (Q18):** people remember the pilot.

Proposed form:

- **A call on the glass.** It names the caller and the distance. The pilot can
  answer or ignore it without looking away from flying.
- **Hail the target.** One key, for any ship or station. A docking request becomes
  one of the things to say to a station.
- **A Comms screen of conversations:** people on one side, the conversation on the
  other. Kills, charges and other events move to a separate log.
- **Found things become questions.** Something in the hold or the log can be asked
  about, so the pilot connects an object with a person.
- **Order when several speak:** warnings, then stations, calls and chatter.
- **What a ship says follows from what it is:** its trade, where it came from,
  where it is going and what happened there.
- **What is remembered** is saved for named people and stations first, because
  every memory costs space in the save.

A clickable mock-up is on the branch `prototype/comms-screen`
(`spikes/comms-screen/index.html`). The principal's verdict on it:

- **Agreed (Q19):** the plain writing is better. It sets the tone for §11.3.
- **Agreed (Q20):** replies also appear on the glass, so a pilot can talk without
  looking away from flying.
- **Open (Q21):** how many replies are too many while flying. Hard to say from a
  mock-up, so it is judged in flight.

Ordinary pilots' lines are authored rows filled from facts the game already
tracks. #460 rules out generated copy.

## 14. How the work already planned affects this

The missing-freighter work ruled on #563 runs in three stages: the freighter
itself, the living world, and the industrial economy. Read on 2026-12-23 against
this proposal. These are findings and recommendations, not decisions.

- **G1: Encounters in the wild should reuse incidents.** Stage 2 builds
  situations that develop while nobody watches, survivors, deception and dated
  reports. That is most of what §10.2 asks for, so the wild needs no second
  encounter system.
- **G2: News already has an age and a source** (#1442). Messages that grow old and
  stop in the wild (§10.4) are the same rule with a longer distance.
- **G3: "Per galaxy" becomes "per island".** The limit of three open incidents
  (#1553), the jump count between them (#1554) and the freight records (#1449) are
  all kept per galaxy. With the address `galaxy × 256 + system` an island keeps
  its galaxy number, so their meaning survives. Wild stars need addresses from
  2,048 up and hold none of this state.
- **G4: Stage 3 gives islands their character.** Real stock, shortages and supply
  chains make a cut-off island poorer in ways a pilot can see, which §10.6 and
  §10.7 need. Freight does not cross between islands.
- **G5: Order.** A2 changes every saved address, and Stage 3 adds saved records
  through #1449. Doing A2 after #1449 means one migration covers both. **Agreed**
  on 2026-12-24 (Q22). Stage 2,
  the conversations of §13 and the first step out of §12.2 do not wait for A2 to
  be designed.
- **G6: Long absences.** Incidents run on game time (#1438), so cases at home can
  expire during an expedition. That fits the slow drift of Q14, but a pilot should
  hear what they missed when they return.
