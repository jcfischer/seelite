# seelite Domain Language

This glossary defines vocabulary for seelite's planned causal world model and points to the specs that own structural details. The core consequence terms originate in work-graph node [“Operational consequences: what can the player change?”](https://github.com/jcfischer/seelite/issues/41). The work-graph map (`soma graph node 1 --repo jcfischer/seelite`) owns the constraints and delivery rules both maps answer to. Since the 2026-09-21 split, gameplay nodes — missions, the expedition story, combat consequence, onboarding, progression — live on a second map, [#460](https://github.com/jcfischer/seelite/issues/460), which **adds constraints of its own on top of #1's**; working one of those nodes means reading both. A node linked from this glossary may sit on either map, so follow the link rather than assuming #1.

## Language

Each `_Avoid_` list is local to the canonical term immediately above it: it
names words that must not be used as aliases for that concept, not globally
forbidden vocabulary. A word can therefore remain canonical for a different
concept defined elsewhere in this glossary. In particular, **Berth** and
**Clearance queue** must not be used to mean **Transit lane**, while each keeps
its own distinct canonical meaning below; `Command` remains ordinary English
for controller input under the explicit scope note on **Intervention** — which
since #283 has a second consumer, `stepAngular`'s commanded rate, and a pad
binding table that speaks of pressing one.

**Display contact**:
A targetable presentation identity outside the generated body list. Its producer
supplies position, velocity, name, hull type and scanner classification —
and, where it knows it, the carrier's operational condition (#351 Q12, the
relay's, so a wreck does not read as a live target);
`src/display-contact.ts` owns this shape under work-graph decision #52. A
contact's display name is a label, with no persistence identity or Carrier slot
meaning. `ship-visuals.md` §2 owns the review fleet's use of it; the other
producers include the raider, Traffic actors, the combat rig, the **Pirate
relay**, its **Relay tender** (a `ship` contact), the **Cargo canister** and
identified derelicts (`long-range-scanner.ts` owns their contact builder).

**Impact**:
One collision event: a ship's hull box meeting a body's sphere, a station's
**Collision proxy**, the megaship staged in a shipyard or the trade carrier staged
at a trade station (each met under the station's id) or another ship's box during normal flight. Its closing
speed is relative to the surface met, in that body's rotating frame where it
spins. `docs/specs/collision.md` owns the law (#75, #302); #303 builds it.
**Scope note, not an _Avoid_ line.** "Contact" is a **Display contact**, a
targetable identity rather than an event; "collision" names the system; one
event is an impact.

**Meridian**:
Two counter-rotating habitats sharing one orbit. Each has a fixed axial trade aperture. The side determines the **Collision proxy**, including that habitat's half of the bridges. These visitor ports have an empty **Traffic roster**.

**Collision proxy**:
A station form's declared set of convex primitives that collision reads in
place of the drawn mesh, with the aperture's opening left out. It is
Three-free and is a function of the form and its seeds. For an aperture of
kind `pad`, the landing well also derives from the admitted hull envelopes <!-- glossary-ignore: pad -->
through `padWellDepthKm` (collision.md §2.2). No drawn vertex may
lie outside it — on an authored trade form (Ring, Drum, Assembly or Wheel),
a shipyard, a refinery or an authored outpost (the Salvage, and the Derrick, Buoy, Rig
and Cluster, which no pool holds yet), no
vertex of the authored model: the sim collides with that whatever is drawn,
so the procedural stand-in that draws until it installs is not solid (nodes
#818, #819, #1031, #1032, #1033, #1073). Its plant or hull is held to 10 m of empty
space and a refinery's rock to 20 m. The megaship staged in a shipyard and the
Bastion staged at a trade station, the trade carrier (not a **Carrier**), are not
part of it: those hulls (`src/staged-hulls.ts`) are solid only while they are drawn
(#1712, #1768).
`docs/specs/collision.md` §2.2 owns it.
_Avoid_: hitbox, collision mesh.

**Review fleet slot**:
A `FleetSlot` layout position in the query-gated showroom avenue. Its `slot`
identifier describes the model and its placement; it has no Berth reservation,
aperture, station or docking semantics. `src/ship-mesh.ts` owns the layout.
**Scope note, not an _Avoid_ line.** The collision step's `FleetShip`,
`FleetStep` and `stepFleet` (`src/sim.ts`, node #664) use "fleet" for every
ship in one step other than the player — a raider, an engaged carrier, a
projected carrier a ship can meet. That fleet has nothing to do with the
showroom avenue's.

**Carrier**:
A named physical asset, actor, or condition in the universe that enables a capability in a bounded consequence area.
_Avoid_: Modifier, influence point

**Carrier slot**:
The persistent identity for a generated place that survives destruction and replacement of its occupying carrier instance. `docs/specs/persistent-world-state.md` §2 owns its key structure.
_Avoid_: Bare global object ID, display name

**Station name**:
What a station is **called** — `QUERIOR`. A third thing beside its `id` (a
lookup key) and its **Carrier slot** (what a save row is filed under). Work-graph
decision “What is a planet called?” amended `docking.md` §12.5's E9: names are
drawn from a dedicated `DOMAIN.STATION_NAME` stream, one fixed sub-stream per
station-type slot, and locally redrawn on a collision. `src/station-name.ts`
owns that policy. The name remains display-only; neither lookup nor persistence
may switch to it.
_Avoid_: using this term for the persistence identity.

**CarrierKey**:
The canonical persisted identity of a carrier slot; a galaxy envelope may store its system-local pair and supplies the galaxy component. The reserved `systemIndex:commander-wreck` identity also uses this key shape for the commander's one death **Wreck**, outside the generated **Carrier slot** roster. `docs/specs/persistent-world-state.md` §2 and §7 own the structure. <!-- glossary-ignore: slot -->

**Carrier instance**:
The original or a numbered replacement occupying a carrier slot.
_Avoid_: Replacement state

**Freight plan**:
The lawful cargo chosen for scheduled commercial voyages from one reading of station stock in ordinary play. It moves no stock. `docs/specs/economy-trade.md` §12 and `src/freight-plan.ts` own it.
**Scope note, not an _Avoid_ line.** A manifest is everything aboard, contraband included; a freight plan is only the lawful cargo chosen for it.

**Freight load**:
The cargo committed to one dated leg of one **Carrier instance**, known by its **CarrierKey**, instance, voyage and direction. It keeps the source, destination and title committed at departure. `docs/specs/persistent-world-state.md` §7 owns the saved form.
Its **Manifest** is frozen at departure; an uncommitted carrier’s manifest stays derived.

**Traffic actor**:
A ship in a station's stable **Traffic roster**, continuous across departures,
arrivals and time outside the player's view. It occupies a **Carrier slot**;
routine movement is not saved history. Its visible callsign and hull variant
derive from that identity and remain stable when it returns.
_Avoid_: Spawn, ambient ship, anonymous ship

**Traffic roster**:
The finite set of **Traffic actor** Carrier slots belonging to one station, one
actor per berth Traffic may call home — the catalogue minus the one berth a
station keeps free for a visitor (#277). Roster size is a population ceiling:
each actor's own
**Traffic schedule** takes it away from its berth for part of the cycle. Hulls
are deterministic draws from the station role's compatible pool, including its
required signature hull, so stations of one role can have different casts.
_Avoid_: Spawn table, traffic density

**Raider slot**:
A **Carrier slot** for a raider, belonging to a system rather than to a
station: one to four per system by government, keyed `raider-00` upward, with no
parent. Raider hulls stay out of every **Traffic roster**
(`station-traffic.md` §1); this is where they live instead.
`src/raider-slots.ts` owns the count and the ids, and
`persistent-world-state.md` §2 lists them in the namespace.
_Avoid_: Pirate spawn, random raider

**Derelict slot**:
A **Carrier slot** for a seeded **Wreck**, belonging to a system: one to three
per system by government. It is empty until its seeded loss, holds a wreck until
the wreck is stripped or taken by other salvagers, then waits for its next loss.
`salvage.md` S1, S16 and S21 own it.
_Avoid_: Wreck point

**Wreck**:
In `salvage.md`'s sense, a persistent hull with tethered containers that a
pilot strips by scooping. It comes from a **Derelict slot** or from a
commander's death or eject, one per commander. The latter uses the reserved
**CarrierKey** `systemIndex:commander-wreck`, not a generated **Carrier slot**. <!-- glossary-ignore: slot -->
Not the just-destroyed raider or
relay that `src/raider-wreck.ts` and **Relay tender** call a wreck: those are a
carrier's `destroyed` condition, and their cargo is **Cargo canister**s.
_Avoid_: Derelict canister

**Scope note, not an _Avoid_ line.** A freighter whose drive failed (node #1443) uses the wreck's place in the sky and is not a **Wreck**: its crew is aboard, it has no containers, and its **Display contact** `kind` is `ship` (node #1447). Its displayed condition, `disabled` or `operational`, says how the hull is drawn, while its carrier row reads `repairing`.

**Distress beacon**: <!-- glossary-ignore: beacon -->
The **Display contact** of a freighter in distress that the pilot has not yet identified. A lost one is listed once the pilot has heard of it (node #1661). One under attack is listed at once, for every pilot in the system, from the moment its raider stops it, and stays listed if it is then lost (node #1447). The beacon can be selected and cruised to from anywhere in the system, and names no ship, cargo or cause. Identifying the ship replaces it with the ship's own contact under the same id, so a selection carries over. While it is the target it sounds the distress signal at intervals. While the attack lasts, the crew can be hailed through it (node #1451). It ends with the ship: cleared, towed or under way. It gives way to the two ships when local flight takes an attack over. One of a false distress call (node #1452) reads the same in every way, gives way to a raider alone, and ends without a wreck when it is ignored. <!-- glossary-ignore: beacon, tow -->
Not the rescue signal of a dead pilot, and not the `beacon` reading of a sweep, which is a dated region and no target. <!-- glossary-ignore: beacon -->

**Encounter**:
One hostile approach to the player, by one or more raiders, from its seeded
draw to its end: inbound, demand (some raiders on a cruise leg), contest, duel, and over — missed, broken, lost,
escaped, fled or destroyed. The draw is a cruise leg's, or a **Pirate relay**'s
call when it or its **Relay tender** is hit (#515): that defender is called in
normal flight, skips the contest and drops straight into the duel, and
`src/relay-defender.ts` owns the call rule. An attack on a freighter
(node #1447) is the third source: its raider is already in the duel, with the
freighter as its opponent, and the pilot is only near it. A pilot who hits that
raider becomes its opponent, and the encounter counts as provoked. While the
freighter is still there, entering cruise ends that and the raider turns back to
it; once the freighter is gone, it lasts until the encounter is over. A false
distress call (node #1452) is the fourth source: there is no freighter, and its
raider waits with no opponent until the pilot is out of cruise and within
interdiction range, or hits it. It then turns on them, and the encounter counts
as provoked. A pilot who leaves local flight before that has escaped it.
`combat-model.md` §3's rung-chosen
composition makes it a group; today's only composition is a single raider
filling one **Raider slot** (#324, #563 owns the rest). It is not saved
history; what a destroyed raider leaves in the world is the slot's own
condition. `src/encounter.ts` owns the phases.
_Avoid_: Spawn, fight instance

**Cargo canister**:
A quantity of a single good dropped by a destroyed ship: one tonne from a
raider (one to three per kill), or one manifest line's tonnes from an ordinary
carrier (`civilian-combat.md` H11). Each leaves the wreck in its own direction and comes to rest ten
seconds later, in the frame of **the body the kill happened beside** as that
frame stands — its own, not a snapshot and not the observer's
(`combat-model.md` §4.1); it stays
until scooped or until five game-clock minutes pass (`combat-model.md` §4.1). A ship scoops one by passing close and
slow, with no module, taking what fits into the hold and leaving the rest in
the canister. It is a **selectable contact** of kind
`cargo` — scanner blip, target lock, and range plus the **relative speed**
(`REL`) on the cockpit Target instrument, which is the speed the scoop gate
checks. The green diamond alone gave a range and no speed, and the gate is a
speed (`hud-and-scanner.md` §3).
Flight state only: it is not saved.
`src/raider-wreck.ts` owns the drop and the scoop.
_Avoid_: Loot, salvage drop, jettisoned cargo

**Standing**:
Whether an ordinary carrier instance is Clean, Wanted or Fugitive at a game
time — derived, never saved, rotating on a clock term, and the true value the
law judges a shot against whether or not it was scanned. The player's own
standing is read off **Legal heat** in the same three words.
`carrier-identity.md` §2 owns the carrier's; `civilian-combat.md` H4 the
player's. A **Scan record** stores a reading of it, taken at a moment; it is not
it.
_Avoid_: Legal status (for a carrier), reputation, bounty flag

**Scan record**:
What the player keeps after pointing an Identity Scanner at an ordinary carrier
and holding it there: the **Standing**, the **Manifest**, and the **Carrier
instance** and voyage the reading was taken on, stamped with when. A member of
that carrier's knowledge row, so it is the player's, not the ship's — the
standing stays derived and unsaved. The manifest stays derived unless a
**Freight load** committed it; a scan of committed cargo saves its lines. Its
increasing age is
the point rather than a defect: an old record is an honest record of a ship that
may since have changed its cargo or its luck. A scan records **no** operational
condition; nothing about identifying a carrier's hold says anything about whether
its hull is sound. #364; `carrier-identity.md` §5 owns the semantics,
`world-state.ts`'s `CarrierScanObservation` the shape.
_Avoid_: Dossier, intel, scan (as a noun for the record — the scan is the act,
the record is what it leaves)

**Drawn name**:
A carrier's proper name — `RAANAR` — rolled from its Carrier key and the instance
it is, so the same ship is called the same thing in two sessions and a replaced
hull is called something new. What the cockpit names a target with, and what a
pilot remembers a ship by. **Display only, entirely**: it keys nothing, saves
nothing, looks nothing up, and `localCarrierId` remains the identity, which is
what makes renaming a carrier in a later generator cost nothing. Two saved texts
quote it: a relayed report keeps the name as it was spoken (#1576), and a wake
notice keeps the cause of death's name as it was at the time (#1660). `carrier-name.ts`
owns the **draw** — the domain, the instance seeding, the shape of a name; the
digram alphabet it draws from is `names.ts`'s, shared with every other name in the
galaxy. `carrier-identity.md` §1 the rule.
_Avoid_: Ship name (that is a hull's model — a `Porter` is a make, `RAANAR` a
name), callsign, label

**Registry**:
A carrier's registration designation — `Kestrel TR-03` — composed from its hull
model, its home station's role code and its roster ordinal. What a filing cites,
because it says which station a ship belongs to: read today it is the Flight
console's `REGISTRY` row and a raider's own lines in Events (`Raider 01`). A hail, a
charge and a relayed report use the **Drawn name** (#1576). The kill feed a later node
writes will cite this rather than the drawn name.
The `TrafficActor` field is named `callsign`; the term is Registry because a
callsign is spoken and a registry is filed. Presentation, like the **Drawn name**,
and for the same reason: neither is a persistence key. Composed by
`carrier-name.ts`'s `trafficRegistry` since #364; `station-traffic.md` §3.2.

> **Scope of the `registry` alias** (added by [#486](https://github.com/jcfischer/seelite/pull/486), the same reading as the `Command` note below). The canonical term is a *carrier's* registration designation. `src/commands.ts` calls itself the **binding registry** — the table of `(command, trigger, scope)` #369 D1 ratified — which is a table of inputs and names no carrier. The two never meet in one sentence, and renaming either would make one word mean two things. Where the shorter word could be read as a carrier's, the prose says "the command registry" or names the module.

**Manifest**:
What an ordinary carrier instance carries on one voyage: up to four lines, each
a tonne good and its tonnes. It is derived unless a **Freight load** committed
it, in which case the load and any scan of it save the lines. What a scan shows
and what a kill drops, one **Cargo canister** per line. `carrier-identity.md` §3 owns
it; `civilian-combat.md` H11 the drop. The Flight console prints this under the
word `HELD`, which is ordinary speech for what a ship is carrying, while the
field behind it is named `manifest` — because **Traffic hold** is a place a
carrier waits and `ScanHold` is a charge, and one identifier cannot serve all
three.
_Avoid_: Cargo list, loot table, hold contents

**Hold**:
The player ship's cargo capacity and what is in it: `usedT`, `capacityT`,
`freeT`, the entrusted share, and one line per good with its owner. `src/hold.ts`
owns the projection and `commanderHold` in `station-commerce.ts` owns the
capacity rule it reads; the station console draws it above the market rows and
the till refuses against the same figures (#443).

Raw ore is persisted commander cargo in whole tonnes, with the 15 family/grade
identities owned by `src/ore-goods.ts`. The Longwall has 3,000 t of dedicated
raw-ore skips; its ordinary hold remains 40 t. Other hulls share their general
hold with ore. `commanderOreBay` and `cargoHold` in `src/station-commerce.ts`
own the compartment rule shared by mining, markets and recovery; `src/hold.ts`
projects its `oreBay` for the glass, labelled `RAW ORE`. Ore contributes flown
mass once. Raw ore sells at any market; a hull change auto-sells it from a
shared hold, never from a dedicated ore bay.

**Ice** is a deposit, never a cargo item: a silicate-class fragment of a ring.
**Water** is the one commodity recovered from it, at four whole tonnes for five
of ice. The Mining Laser melts it; the drill still takes the fragment's silicate
ore. Water rides the general hold, the Longwall's included. Stations buy it and
none sells it. `src/water.ts` owns the conversion and which fragments are ice.

It is the *player's* hold and nothing else's. **Manifest** above is what an
ordinary carrier carries, **Traffic hold** is a place a carrier waits, `ScanHold`
is a charge, and a **held launch** is Traffic refusing one — four senses the same
English word reaches for, which is why each has its own name here.
_Avoid_: Inventory, cargo bay, hold contents (for the manifest)

> **Scope of the word `HELD`** (node #696, #473 D10). Two screens print it and they name different things. The docked Market tab's `HELD` column is the player's **Hold** — the pilot's own lines, per good, read through `pilotGoods` in `src/hold.ts`; a consignment's share stays in the hold line. The Flight console's `HELD` row is a carrier's **Manifest** (above). A ship is carrying something in both, which is why the plain word serves both glasses; the identifiers behind them — `held` on a market row, `manifest` on a carrier — are what keep the two apart.

> **Scope of the `hold` alias** (added by [#486](https://github.com/jcfischer/seelite/pull/486), the same reading as the `Command` note below). A fifth English sense is a **held key**: `Trigger.hold` in `src/commands.ts` says a binding is flown by keeping a key down rather than by pressing it — #369 D3 splits `x` pressed from `x` held on exactly that — and #381's storage slice writes it into `seelite:bindings`. It is a property of an input and never of cargo, a carrier or a launch, so it takes no canonical name here; it is listed because it is durable now, and a reader meeting `{ kind: "key", hold: true }` in a stored blob should find it rather than wonder which of the four it is. The `_Avoid_` line above is **Hold**'s and not this note's.

> **... and a sixth: a held opening** (#882). `OpeningRun.held`, `Game.holdOpening` and `?cinematic=held` hold the **Opening** at a named shot and shown second — see that entry's note, which is where the sense belongs because it is about a sequence standing still, not about carrying anything. Never cargo, a carrier, a launch, or a key being kept down.

**Holdings**:
Information sales belong to this owner too: a future paid sale must change the
wallet and call `transferIncidentCopy` in one Holdings act, committed through
SaveStore. `src/incident-memory.ts` records custody and buyer receipts, including
the amount already paid; it does not authorize a payment or change credits.

Everything a pilot owns that an act can move: the commander (credits, cargo,
equipment, **Hyperspace tank**, hull), the Requests journal, the **Ladder** record with its
purchase basis, and the pending ladder credit. `src/holdings.ts` owns what a
pilot's act does to them and to the world it writes — a Request settlement, a
market trade (hull sale included) and a canister scoop since #626, and a
carrier transition, a jump arrival and a dock since #627, a missing-shipment
handover since node #1437, the help a pilot gives a disabled freighter since
node #1443, and what a death
takes, by cause, since node #704 (`commanderAfterDeath`), paired with the
dying inventory's wreck in the world by node #705 (`holdingsAfterDeath`) — so the
rule that the purchase basis follows the cargo has one copy, and so does a settlement's mark
with the flown hull's **Hold** (the till's own mark is
`transactAtStation`'s). A player's kill pays its Bounty and its combat ladder
credit in that one carrier event, and the carrier event is the one write
for **every** carrier transition, whoever's act it is: one that is not the
player's kill is only the world write, so the module's reach is a little wider
than what a pilot owns. `Game` keeps the four fields (one save
schema, #437) and adopts what the module returns; a refusal returns the very
objects it was given, and a carrier transition that is not the player's kill
returns the same holdings beside a new world. Since #631 the module also owns
`adoptEffects`, the rule for what `Game` does once it adopts an outcome at its
one adopt point: the save, the two console revisions and the repaint, derived
from which references changed. That rule also takes a world write made outside
Holdings (the cause `"world"`: an offence and its lazy clear), so its reach is
wider again than what a pilot owns.
_Avoid_: purse (`ladder.ts`'s local credits and cargo), ledger (an
**Incident**'s record of offences)

**Scope note, not an _Avoid_ line.** **Commander** is canonical, so it does not
belong on the _Avoid_ line above. It already names two things a player meets —
the save in the overlay and the console tab — and the commander *state*
(`CommanderState`) is one of the four parts of Holdings, not the whole.

**Legal heat**:
The player's per-galaxy offence score: an offence adds to it, it decays lazily
on a 30-minute half-life, and it reads as Clean, Wanted or Fugitive at its
thresholds. Saved as `LegalStatus`; the reading is derived. `combat-model.md`
§4 owns the semantics, `civilian-combat.md` H4 the figures.
_Avoid_: notoriety, wanted level

> **"Bounty" left this line in #508.** It was listed as a word for heat, and it
> is a job family now — **Bounty** below — so an _Avoid_ entry here banned the
> canonical name of another term. The rule it carried stands: heat is not a
> bounty, and nothing pays for heat itself.

**Pirate relay**:
The first infrastructure **Carrier** (#43, production since #351): one
**Carrier slot** per system with a station, `relay-00`, standing a few hundred
kilometres off one station's approach and moving with it. Whether a system's
relay is *active* is a seeded roll that falls with government, 80% in an
Anarchy to 10% in a Corporate State; an inactive one is absent. Its capability
is **Route detection**: the system's raiders find most ships on the route to
the station it watches. It is found by its signal, identified inside its own
range, destroyed by the pulse laser, and replaced on the game clock.
A destroyed relay stays drawn and selectable but is no combat target: the
gun's aim lets go, there is no on-target mark, and the Target panel reads
`RELAY · DESTROYED`, then `REPAIRING` (#351 Q12).
`src/relay-slot.ts` owns its persistence ids and its plan, `src/relay-visit.ts`
what one visit reads of it and does to it, `src/pirate-relay.ts` the rest;
`docs/prototypes/relay-codex.md` records the prototype's decisions and #351's
receipt the production ones.
Not to be confused with the **System relay**, which is an information channel.
The rescue beacon a pilot broadcasts after a death is a distress signal. <!-- glossary-ignore: beacon -->
_Avoid_: Pirate base, sensor buoy <!-- glossary-ignore: Pirate base, sensor buoy -->

**Relay tender**:
The pirate relay's repair ship (#351): a tug, carrier slot `relay-00/tender`,
that flies in from far out when a destroyed relay starts its repair and parks
at the wreck. Destroying it sets the repair back by a wreck and a repair
(`persistent-world-state.md` §4's opposition) and the next tender comes a wreck
later. It is what makes the relay's recovery interruptible. `src/relay-tender.ts`
owns it.
_Avoid_: Repair convoy, repair drone

**Raider outpost**:
The fourth station type, `outpost` (#490): the raiders' haven. Placed by #491 in
every system whose `raiderSlotCount` is at its height — the two most lawless
governments — at a Trojan point of a drawn planet's orbit, star-centric and a
sixth of a turn from the planet, so it is a place of its own and never the
station the **Pirate relay** watches. Its berth admits only a Wanted pilot
(D5) and it witnesses nothing (D10), but until it has a market (#490 D6) its
berth is closed to every pilot, refused as `"closed"` rather than as hostility.
Its Traffic stays on its own side: no lawful station's carrier flies to it.
`galaxy-generation.md` §6.4 owns where it stands and `station-types.md` §5.5
what it carries; `src/system.ts`'s `hasRaiderOutpost` is the incidence rule.
"Outpost" means this and nothing else since #490 D2 withdrew its retirement.
_Avoid_: refinery outpost, haven (as a type name)

**Route detection**:
The pirate relay's dial on the leg law (`raider-slots.ts`' `RouteDetection`):
`law` is the ordinary draw; `watched` is a watched route while the relay is
operational, where 90% of legs meet a raider given an operational **Raider
slot** to send; `none` is that route while the relay is down. The dial moves
the chance's threshold and not the draw, so a `watched` leg meets the raider
the law would have sent. `combat-model.md` §3 states it beside the law.
_Avoid_: Encounter modifier, danger bonus

**Interdiction contest**:
The skill contest that decides an interdiction (`combat-model.md` §3): the
initiator holds a heading lock through a charge while following at part of its
turn authority, and the target breaks it by turning away. One function for any
initiator, player or NPC. `src/interdiction.ts` owns it.
_Avoid_: Interdiction minigame, pull-over

**Traffic schedule**:
A Traffic actor's game-clock sequence of parked and away intervals. An away
interval expresses desired home state rather than an arrival deadline. A
real visit may attach to that interval; physical travel and contention may
delay it. Each station role sets a parked-duty band, while
actor phases vary within it. At most one pending movement intent reconciles the
actor toward its current scheduled state under `station-traffic.md`'s “Delay
and reconciliation” rule. No bound is promised on how long a full station waits for its next departure.
_Avoid_: Random spawn timer

**Traffic route**:
A home-owned Traffic actor's deterministic visit to another compatible station
in its current system and back. Its Carrier slot stays in the home Traffic
roster; the slot's **CarrierKey** identifies the visitor everywhere, and the
destination may hold its Berth for that key without adopting the slot. The
route composes the shared launch, cruise, Traffic hold, Clearance, Transit-lane
and arrival laws, and derives routine progress from the game clock.
A system with no eligible other station retains an abstract away interval —
for a local; a **Hauler**'s away interval is spent in another system.
_Avoid_: Spawn path, roster transfer, timetable

**Hauler**:
A **Traffic actor** whose **Carrier slot**'s vocation sends every away interval to a
station in another system, one jump within its hull's `tankLy`, and home again
(`inter-system-traffic.md`, #262). Its slot, **CarrierKey** and saved row stay
at home; its destinations are fixed when the roster is built. The other
vocation is a **local**, which keeps the in-system **Traffic route**; a role's
signature slot is always local.
_Avoid_: Roster transfer, inter-system spawn

**Local**:
A **Traffic actor** whose **Carrier slot**'s vocation keeps it in its home
system: it flies the in-system **Traffic route**, or the abstract away interval
where it has no eligible station (`inter-system-traffic.md` §1). The other
vocation is a **Hauler**. Not a **Local run**, which is a courier job.
_Avoid_: In-system hauler

**Lane point**:
Where a **Hauler** leaves or enters a system: this system's **Jump** arrival
point for ships coming from the system at the other end — 1 AU out on the
bearing between the two, or further where a body is in the way — offset by a
per-voyage annulus so no hauler stands on the player's own arrival. The point a
hauler leaves `A` for `B` from is the point ships arriving in `A` from `B`
appear at.
Not the **Transit lane**: bare "lane" stays the Transit lane's.
_Avoid_: Jump gate (none exists)

**Jump instant**:
The game-clock instant a **Hauler** jumps, fixed by its schedule rather than by
its progress: the interval boundary plus a static bound on the uncontended
trip to the **Lane point** plus a fixed slack. An early hauler waits for it;
the system at the far end always sees the jump at this instant, which is what lets
one system derive another's arrivals without replaying its queues
(`inter-system-traffic.md` §4).
_Avoid_: Departure time (a schedule boundary is not a jump), jump slot (the **Berth** entry's scope note already gives "slot" its senses)

**Traffic hold**:
A deterministic station-relative point outside the docking cone where a
Traffic actor waits for a compatible Berth and the Transit lane. Holds are
off-axis and leave the player's approach corridor clear. A carrier that
gives way to the player waits where it stopped on its line in, at least 1 km from
the aperture and also off-axis (#1672); that place is not a Traffic hold.
_Avoid_: Staging point, queue slot, parking berth

**Diversion**:
What a shot — or an impact (`collision.md` §6, node #664) — that opens a
carrier's hull does to it. In one tick the carrier is disabled with the
shooter's provenance, or the impact's, and taken in for repair under its home
station's, and from then on it is **parked at home**: drawn in a berth, holding
it, off its route and off the scanner, until the first departure its own schedule
makes at or after the repair's floor, when the same instance flies again. The
word is for the whole of it, not for the `disable` — a diversion is a place a
carrier is, and `trafficPresence` names which of `flying`, `parked-home` or
`absent` a carrier row describes. Killing a carrier that is on one is still a
kill, with its replacement schedule. `docs/specs/civilian-combat.md` H3b, H3c and
H3d own the decision, and `in-system-route-traffic.md` §5 what it does to the
projection.
_Avoid_: Recall, tow, recall-to-base, wound

**Scope note, not an _Avoid_ line.** A freighter whose drive fails on its way (node #1443) is not on a diversion. It lies where it stopped until it is helped or towed home, its carrier row reads `absent` and not `parked-home`, and the code and the save say `distress-tow` and `towed`. `src/traffic-engagement.ts` owns it. <!-- glossary-ignore: tow -->

**Held launch**:
The player's launch request after Traffic refused it, kept with its first
`readyAt` (#314). It goes before every carrier outside the aperture, so it waits
only for a ship already there (#1672). It leaves by
itself on the first step the lane is the player's. It ends on cancel, on a
system change, or on any step the ship is not docked at that station. A state
of a request, not a place: a **Traffic hold** is a place. The code calls it
`launchHold` (`Game.launchHold`, `LiveCockpitState.launchHold`,
`LAUNCH_HOLD_NOTICE`); that name means this state and never a place.
_Avoid_: Launch queue

**Lane wait**:
How long the player waits for the Transit lane under a live grant or a **held
launch**, and why: Traffic's reason plus the time until the last route ahead
gives the lane back (`playerLaneWait`, #521). Shown as `~Ns`: that time plus
the turn's own latency, rounded up, and never a guess — no figure when Traffic
cannot say. It is an estimate because a collision can interrupt a route. The
glass writes it as `WAIT`, not `HOLD`, which already has four senses here.
_Avoid_: Lane queue position, ETA (the ETA is a target's)

**Instance ordinal**:
The stable sequence number distinguishing the original carrier instance from its replacements. `docs/specs/persistent-world-state.md` §2 owns its allocation rule.

**Capability**:
What a carrier enables while it has a particular operational condition.
_Avoid_: Bonus, percentage effect

**Capability carrier**:
A generated station child representing one independently available service: market, equipment or the station type's exclusive service. Its `capability` carrier kind and `/capability/` persistence-key segment name this carrier, while its operational condition determines whether that service is available. `docs/specs/capability-operational-time.md` owns its timing contract.

**Intervention**:
A player action that changes a carrier's operational condition or recovery process.
_Avoid_: influence spend

> **Scope of the `Command` alias** (added by [#71](https://github.com/jcfischer/seelite/pull/71), and it is that PR's reading rather than a ruling from [#41](https://github.com/jcfischer/seelite/issues/41), which introduced the term and did not address the question). Every term in this file is a term of the **consequence model**, so the alias bans "Command" as a name for *a player act on a carrier* — not as an English word. `Game.command(id)` runs one command, and `resolveKey` and `resolvePad` map a keypress or a pad press to the ids it reaches in the layout in force — it was `Game.command(key)` until [#381](https://github.com/jcfischer/seelite/issues/381) folded the dispatch onto command ids, and the `commandKey(key)` that stood beside it through that node's first three slices went in its fourth — and `ComputerCommand` is one frame of an autopilot's output; neither is an intervention on a carrier, and renaming them would make the canonical term mean two things. If the model's owner reads the alias more widely than this, this note is what should be corrected.

**Operational condition**:
A carrier instance's objective physical condition. `docs/specs/persistent-world-state.md` §3.2 owns the enumeration.
_Avoid_: Status flag, lifecycle

**Last-known state**:
The player's timestamped knowledge of a carrier, from one approved information
channel or several. It holds a **Scan record**, an observed operational
condition, or both — a carrier that has been scanned and never docked at is
known, and knows nothing about its hull — plus any private facility facts. It may
differ from the objective condition when events happen out of sight. It never
expires; its increasing age carries the uncertainty until an approved information
channel refreshes it.

The same row also holds any **private facility facts** the player has checked —
black-market presence at a refinery is the only one in v1 (#275). Those are
scoped to the carrier's persisted identity rather than to the instance, so
unlike the observed condition they survive the carrier being destroyed and
replaced; the row stores only when the fact was learned and from what source,
never the generated value, which the baseline supplies once a marker exists.
_Avoid_: Live map state, discovery status

**Offer**:
Work available from a named requester. `docs/specs/missions-and-requests.md` §1–2 owns offer identity, details and acceptance.
_Avoid_: Accepted request (before explicit acceptance)

**Lead**:
Sourced intelligence about an object or search region. `docs/specs/missions-and-requests.md` owns observation, confirmation and refresh rules (§1 and §5). Retaining one is the `retain` action, and that is the word in the code and the save; the screen says **Keep for later** and labels the row **kept**. The principal read `Retain lead` and asked what it meant (#459) — one reader, so this is a ruling rather than a finding about players.
_Avoid_: Mission, confirmed target (for unconfirmed intelligence)

**Pursuit**:
A chain of jobs the pilot has taken on as one question, opened at a job's report and closed by an answer or by giving it up. It is the glass's word for what the code, the specs and the save still call an **arc** — `arcsById`, `arc-journal.ts`, `MAX_OPEN_ARCS` — and that split is deliberate: the record keeps the structural name, the pilot reads a pursuit. The Journal draws one as a thread apart from the one-off jobs, and the Board names the pursuit an offer would continue. `docs/specs/missions-and-requests.md` §6 owns the Board and Journal split, `src/arc-journal.ts` the record.
_Avoid_: Arc, quest (on the glass; both stay in code and specs)

**Personal tip**:
A one-step **Pursuit** offered by someone the pilot helped: a rescued captain or the buyer of a flight recording. It names one posted job in another system, with its source and age. `docs/specs/missions-and-requests.md` §6 owns its rules and `src/follow-up.ts` implements them (node #1456).
_Avoid_: Follow-up mission <!-- glossary-ignore: Mission -->

**Sweep reading**:
A dated system-scale observation from the pilot's own Long-Range Scanner: generated source identity, a general region and observation time. `docs/specs/system-sweep.md` owns its charge, refresh and age rules; `SweepReading` in `system-sweep.ts` is persisted in `CommanderRecord.sweepReadings`. A completed sweep replaces this system's readings, including absences; between sweeps they age unchanged. Separate from a retained **Lead** in Requests: it has no confirmation action, identified carrier reference or condition snapshot. Neither grants discovery or targeting. Completing a sweep also charts one undiscovered stellar belt site, when available, through `recordBeltSweep`. The per-galaxy knowledge row remains authoritative.
Scope note: a sweep reading's region is never a **Display contact** or a target; it is never selectable. The Sweep tab’s Target button selects the separately charted belt site in Navigation.
A raider-pressure reading carries a **pressure strength** — light, moderate or heavy, recorded at observation and never a count — and, without a raider outpost, names the system's **cruise lanes**: where the leg law meets a raider. "Cruise lanes" is not the **Transit lane** and not a **Lane point**; write it in full. `docs/specs/system-sweep.md` owns the buckets (node #769).

**Local run**:
A courier job that delivers inside the posting system, posted by every station whose system has a second station. Its own post on the board beside the courier floor, so settling one never rerolls the other. `docs/specs/first-useful-day.md` D2 owns why it exists; `docs/specs/ordinary-requests.md` §3 records the second post.
_Avoid_: Tutorial job (it is posted for every pilot)

**First day**:
A guided new game's first job, from a docked start to a reported delivery, and the port-console tab that lists its steps for every commander. The step is derived from state and never saved; only New game's guided or free choice is. `docs/specs/first-useful-day.md` owns it.
_Avoid_: Tutorial (there is no separate mode), onboarding (in the pilot's copy)

**Opening**:
A new game's first flight, filmed: the rift forming, the arrival from witchspace, a fly-past and, for a guided game, the planet fly-by, the station approach and the dock into its **First day**. A real flight in the sim, watched or skipped into the same state, with #530 D6's placement as its fallback. `src/opening.ts` owns the script and which shot shows it, `src/opening-camera.ts` how each shot is framed, and #530's resolution the decisions.
_Avoid_: Intro, cutscene (it is not a film; the flight is the game's)
A song's first **section** is named `intro` in every score — the waltz and
each of its **Versions** — which is music's word for it and never this
flight. A reviewer flagging that has found the alias rule firing on a
section name.

> **A third way through it: held** (#882, `?cinematic=held`). `OpeningRun.held` — reached through `Game.holdOpening` — runs the script to a named shot and shown second and stops there, so a capture or a probe can sample one step as many times as it likes, or step through the script one step per call. It is the same flight at the same `OPENING.dtS`, and it runs **no wall time**, which is what makes it the wrong evidence for anything that takes real seconds to look right — the arrival's rift is one of those — and the right evidence for where the camera and the ship were at each step. A row that holds says which of the two it is measuring.

**Station control**:
The voice that speaks to a guided pilot on the docked station console and in the Communications log during the first day. `docs/specs/first-useful-day.md` D3 owns where it speaks and when it stops.
_Avoid_: Dockmaster, tutorial prompt

**Approach control**:
A station's voice on the radio in flight: it answers each change of a docking clearance and welcomes an arrival. Spoken through the ship's radio in the **Natural voice** when the player has it, else the synthesised voice (#600); `src/comms.ts` owns its clearance and arrival lines and when they are said, and `src/pilot-lines.ts` its opening, goodbye and distress reports in a **Conversation** (#1575). `src/pilot-topics.ts` owns what it says about its shortages and overdue loads (#1577). Not **Station control**, which is the first day's voice on the docked console.
_Avoid_: tower

**Hail**:
The pilot opening a **Conversation** with a selected ship or station by radio. `docs/specs/communications.md` §2 owns its range and what answers. Specified by node #1573 and built by #1575.
**Scope note, not an _Avoid_ line.** The struck carrier's hail (`hailText`, #396) keeps its name. It is a **Transmission**: a line to the pilot that expects no answer.

**Call**:
A ship, station or known person asking the pilot to talk. It waits a stated time and may be ignored at no cost. `docs/specs/communications.md` §2 owns it (#1573, built by #1575).
_Avoid_: Incoming hail
**Scope note, not an _Avoid_ line.** A **Call** is not a "message", but the word stays ordinary English for any text the game shows or an error carries.

**Transmission**:
A radio line that expects no answer: the struck carrier's hail, a relayed report, **Approach control**'s reply. `docs/specs/communications.md` T1 owns the difference from a **Call**.

**Conversation**:
What is said between the pilot and one other party, from the answer to a **Hail** or **Call** until it ends for a stated reason. One is open at a time, and the game keeps running. Its **Topics** are authored rows. `docs/specs/communications.md` owns it (#1573, built by #1574).
_Avoid_: Dialogue tree, chat

**Topic**:
One thing the pilot can say in a **Conversation**, with its answer, the condition for offering it and at most one effect. On screen it is a reply. `docs/specs/communications.md` §3 owns its shape.

**Remembered person**:
A named person or a station whose dealings with the pilot are saved. `src/incident-memory.ts` owns the people of an incident the game still keeps, and `src/known-people.ts` owns the galaxy's list, which holds the stations and the people of incidents it has let go. A merchant can have a row in both and is shown once. An ordinary pilot is never one. `docs/specs/communications.md` §5 owns the rules (#1573, built by #1578).
**Scope note, not an _Avoid_ line.** "Contact" is a **Display contact**, not a person. The field `contacts` in `IncidentMemory` keeps its name.

**Events**:
The second view of the Comms page, which takes over the Communications log's lines when #1576 ships. Until then, entries here that name the Communications log describe the game. `docs/specs/communications.md` T44 owns what it holds.
_Avoid_: Log (on the Courier that key opens the **Journal**)

**Natural voice**:
The speech model the game can speak with, run in the player's browser and downloaded from the site when the player says yes (#604): Kokoro-82M through onnxruntime-web. The settings row Voice holds the answer, and the synthesised voice speaks whenever it is not ready. `src/neural-voice.ts` owns it; the map's Constraints carry the ruling that makes it the one trained asset.
_Avoid_: neural voice (in player-facing text), TTS

**Numbers station**:
A transmission overheard far off in the Berlin bed's calm: groups of digits in a machine voice (the **Natural voice** when the player has it, else the synthesised one), the system's own and in the system's order, played through an echo on the music bus (#600). The director says when and what; `src/comms.ts` owns the phrases.
_Avoid_: Radio chatter (it is not addressed to the pilot)

**Accepted request**:
A job the pilot has explicitly committed to undertaking for a requester. `docs/specs/missions-and-requests.md` owns concurrent commitments and progress (D1 and §3).
_Avoid_: Active mission (when implying a single accepted job)

**Tracked request**:
The thing the pilot has chosen to guide the cockpit next-action cue: an accepted request while one is running, and between steps the **Pursuit** the finished step belongs to. One thing is tracked at a time. A report carries the choice to the pursuit, whose question and, while its stage is a lead, its lead line the cue then shows; accepting the next step makes that step the subject. `docs/specs/missions-and-requests.md` owns manual tracking and its interface (D2 and §6).
_Avoid_: Active request (when conflating tracking with acceptance)

**Ready to report**:
An accepted request whose objective has been satisfied but whose result has not yet been reported to the requester. `docs/specs/missions-and-requests.md` §3–5 owns report eligibility and settlement.
_Avoid_: Completed request (before reporting)

**Board**:
The station console's tab that lists the offers posted at the station the pilot is docked at, and nothing the pilot has taken on: an accepted or completed job has left it, a cancelled or failed one is a standing offer, and no **Pursuit** appears. An offer that is a step of one of the pilot's open pursuits carries one line, `Pursuit: <question>`, so a pilot reading the board can tell which posted job carries a question further. `docs/specs/missions-and-requests.md` §6 owns the split and its rows (node #1392).
_Avoid_: Requests tab (the tab is Board), offer list

**Journal**:
The cockpit's left-console tab where the pilot reads everything they have taken on, docked and in flight: a missing-shipment lead's **Reports** first when one is held, then the **Pursuits**, then the jobs, then Past. A view over the journal's status, never a status of its own, and Past is one of its sections rather than a tab of its own. `docs/specs/missions-and-requests.md` §6 owns the order and its words (node #1392).
_Avoid_: Requests tab (the tab is Journal), Archive, History (as if a tab were stored on the request)

**Search region**:
The bounded area a lead gives the pilot to search before identifying a hidden target. `docs/specs/missions-and-requests.md` owns region cues and identification boundaries (D5 and §6).
_Avoid_: Target position (before identification)

**Entrusted cargo**:
Requester-owned goods carried in the pilot's hold for a request. `docs/specs/missions-and-requests.md` §4 owns hold usage, sale restrictions and return/loss settlement.

_Avoid_: Player cargo, reward cargo

**Scope note, not an _Avoid_ line.** The pilot *hands over* a consignment;
they *deliver* goods of their own. **Deliver** stays canonical — it is the
action id, the DOM attribute and the right word for a procurement job — so it
does not belong on this entry's _Avoid_ line, which is for words canonical
nowhere. What the rule bans is the narrower thing: `Deliver N t X` as the
**label over cargo already aboard**, where it reads as an instruction to
supply something. #446
found a pilot buying 8 t of Food they were already carrying; the details pane
read *entrusted* at the time, so what the two together show is that the label
on the control is what gets acted on, not that the label alone caused it.
`deliverAction` in `src/requests-view.ts` owns both labels and
`tests/requests-view.test.ts` holds the entrusted one against `/deliver/i`. The
same distinction runs through the in-flight cue (*carried* against *sourced*)
and the settlement.

**Bounty**:
A job family (`ordinary-requests.md` D2): a lawful station pays for destroying
a named **target carrier** in its own system while that target is operational,
claimed where it was posted (#495). The pirate relay is the first target (#508).
Only a Clean pilot may accept or report one (#495 D2); the kill is recorded as
evidence on every accepted Bounty naming that carrier when it happens, not read
off the world at report. A kill before acceptance pays nothing
(`civilian-combat.md` H8). The relay's Bounty lists locked without the
**Long-Range Scanner**. `jobs.ts` owns the binder and the figure.
_Avoid_: bounty hunting, reward (for the payment)

**System relay**:
The public station-condition report received when the initial world is
established or the player later enters a system (#116). It refreshes Last-known
state for every station there, and preserves any private facility facts already
checked, but reveals no new ones such as black-market presence. Opening the Galaxy Map does not contact a System relay.
_Avoid_: Live galaxy feed, long-range scan
_Scope_: that Avoid line bans the phrase as a name for **this report** — the
phrase is quoted there and here to name the ban, not used as a name. It does
not reach the **Long-Range Scanner** below, which is a bought module and a
different thing entirely: a report about stations against a reading of one
carrier's signal.

**Long-Range Scanner**:
The module a pilot buys at a Shipyard for 1,000 Cr (#481, under #468) to read
a **Pirate relay** at all: strength and bearing at range, identification much
closer in, which is #43's close regime — `relay-signal-range.ts`, a leaf, owns
the signal range so the module catalog can read it without a cycle (#1114),
`pirate-relay.ts` owns the identify range and re-exports the other, and nothing
restates them. Unfitted, nothing is read: no cue, no contact, no
target, and no identification is recorded. **An identification already
recorded is not erased, only unread** — the relay goes dark and is found again
when the module is back. The relay's **Route detection** dial is deliberately
untouched, so the effect is felt by a pilot who cannot find its cause (#479).
It is also the requirement a relay **Bounty** carries: without it the offer
lists locked and draws no Accept (#489, built in #508).
Not the **Identity Scanner**, which reads a hull held on target.
_Avoid_: system scanner, sensor upgrade

**Recovery process**:
A named, visible, and interruptible in-world process that repairs a carrier instance or replaces it with a new one.
_Avoid_: Respawn timer

> **`repairing` is the persisted spelling of "a recovery process is live"** — both kinds, repair and replacement. A carrier awaiting a replacement is `repairing` in `docs/specs/persistent-world-state.md` §3.2's enumeration and in `src/world-state.ts`, which is narrower than this entry reads. **The exception is a scheduled replacement (#324 part d):** a destroyed row carrying one stays `destroyed` until `startsAt`, and it becomes `repairing` only when the lazy start materializes (§4). The descriptor's own `kind` says which process it is, and §4 makes the kind decide the valid completion. Renaming the condition is a `worldSchemaVersion` bump, so it is a decision rather than a tidy-up.

**Causal episode**:
The bounded provenance unit for the latest related operational transitions at one carrier slot. `docs/specs/persistent-world-state.md` §5 owns its retained facts and compaction rule.
_Avoid_: Full event log

**Incident**:
Scope note: `src/incident-memory.ts` uses the qualified names `IncidentMemory`,
`IncidentFact` and `IncidentPromise` for missing-shipment knowledge bound to a
voyage generation. `IncidentTimeline` and `IncidentPhase` likewise name what game
time has decided about a missing shipment, whoever knows of it. None of these
names the offence-pricing unit below.

The unit an offence is *priced* on: one strike on a carrier and the kill that ends that strike's repair, charged as the largest offence in it rather than as their sum — 15 then 25, 40 together, never 55. It is not a **Causal episode**, and the difference is not a matter of taste: the kill's `interrupt` closes the strike's episode and its `destroy` opens one that replaces `episodes[key]` wholesale, so a strike and the kill that follows are *two* episodes and the ledger keeps no memory of the first. What carries the charge instead is **the incident's own record**, and since #396 that is two places rather than one: the carrier's own row for a hull strike and a kill — `trafficPresence` says whether the ship is standing in its home berth, and the repair's `startedAt` is the clock the standing the strike was judged on derives from, standing being never saved — and `LegalStatus.assaulted` for the sustained-fire rung, which lands *before* that row has anything to say because the one transition an ordinary carrier gets from the player is H3c's `disable`, written by the strike. `docs/specs/civilian-combat.md` H9 owns the ruling and H6 why the second list is where it is. **Both are read inside one event since #633**, `legal.ts`'s `chargeOffence`: `Game` hands it raw facts — the carrier's instance and the strike's clock, which `traffic-engagement.ts`'s `strikeClock` reads off the row through `trafficPresence` — and the event derives the standing at both clocks, reads the assault list out of the world it was given, and charges the difference. `Game` names none of the steps. **No _Avoid_ line, deliberately:** the word to avoid naming this unit with is "episode", and **Causal episode** is canonical two lines above, so an alias line here would misfire on correct prose — as the one under **Transit lane** did.

**Sustained fire**:
The gun's way onto the third rung of an offence against a Clean carrier — `ASSAULT_FIRE_S` seconds of fire that has *landed* on one carrier, charged at `OFFENCE_HEAT.assault` and **held across the gaps** between hits, because the act is the pilot's intent measured in what it did to the hull rather than in whether the crosshair stayed steady. **The persisted and API spelling is `assault`** (`LegalStatus.assaulted`, `chargeOffence`'s `"assault"`), and the notice the pilot meets it on says "sustained fire": one rung, three spellings, and the reason is that the save and the function names were written first and the player's word came from the flight report. It is not a **Hearer**'s doing — an offence with nobody in earshot is still charged — and it is not the strike: the rung exists precisely because the hull has not yet agreed. `docs/specs/civilian-combat.md` H4 owns the duration and the interval the figure may not leave. **A missile hit is the other way onto the rung** (#1681): one hit by the pilot's missile charges it at once, shields or no shields, under the same latch, and the notice says "missile hit".
**Scope note, not an _Avoid_ line.** `assault` is canonical as the save's and API's spelling — `OFFENCE_HEAT.assault`, `assaultCharged`, `LegalStatus.assaulted` — so an _Avoid_ line naming it would misfire on every correct use of it, which is the shape §Language's Transit lane note rules out by name. What is worth saying is the scope: the strike is an assault too, so "charged with assault" means two rungs unless the rung is named. "Sustained-fire charge" is the phrase to drop, because the charge is the heat and the fire is the act.

**Hearer**:
A lawful station (any but a **Raider outpost**, which hears nothing: #490 D10) that was within earshot when an offence was committed against a carrier — `DISTRESS_RANGE_KM` in a straight line from the **victim**, never from the pilot, which is #396's amendment of the frame-body reach `civilian-combat.md` H5 had inherited. `src/distress.ts`'s `stationsInEarshot` computes the set, inside `legal.ts`'s `chargeOffence`, which takes every station in the system as a required fact (#633), so an empty set is the answer "nobody heard it" and not the absence of having looked. **It is the physics, not the verdict.** Being heard is what puts a berth in `LegalStatus.witnesses`, and the refusal H5 names needs the heat the same act filed as well — which is why `distress.ts` returns keys and no judgement, and why the two words are not interchangeable in either direction.
_Avoid_: Bystander, neighbour (both say "near" where the rule is "heard")

**Incident report**:
What one station has heard of an attack on a freighter, kept apart from what happened: the station that heard it, the time it heard it, and whoever holds that copy now. `src/incident-reports.ts` owns it. A station hears a **Mayday** within `HAIL_RANGE_KM` of where the attack began, which is radio reach and not the earshot of a **Hearer**: a hearer is within `DISTRESS_RANGE_KM` and may convict, a report names no ship and no attacker. The pilot's ship carries a report to its next dock. Galactic news needs two stations that each heard it for themselves.

**Exclusive promise**:
The pilot's undertaking to give a flight recording to nobody but the merchant who paid double for it, for `EXCLUSIVE_WINDOW_S`. `src/recording-promise.ts` owns how long it binds. Giving the recording to the authority in that time breaks it.

**Private tip**:
The overdue-shipment report a refinery's merchant gives a pilot who docks there. A merchant who hears that an **Exclusive promise** to them was broken gives none for `EXCLUSIVE_WINDOW_S`. They hear of it only through the authority's record, which the pilot's ship carries to another lawful station and back. `src/breach-report.ts` owns that and the trust read from it. A carrier's relay, a sweep and a station's **Incident report** are not private tips.

**Causal-episode ordinal**:
The stable sequence number distinguishing successive causal episodes at one carrier slot. `docs/specs/persistent-world-state.md` §4 owns allocation; §5 owns retention and compaction.

**Consequence area**:
The station, system, or named route affected by a carrier's capability.
_Avoid_: Territory

**Aperture frame**:
The station-local frame the docking checks are stated in: the outward aperture axis, the slot's current roll, the aperture rectangle, and the **phase-zero reference** the roll is measured from. `docs/specs/docking.md` §3 and §5 own its content; `src/docking.ts` is the one place it is *assembled*, and `src/sim.ts` is the one place the reference comes from — the station's own along-track direction, because that is where the orbit is and because a reference derived from the axis alone jumps as the axis swings (#126). Every tolerance is measured in the station's *velocity* frame, never the star's.
_Avoid_: Docking port, world-space approach vector

**Closing-speed gate**:
The bound on `|v_rel|` at the instant of crossing the aperture plane, measured in the station's frame. `docs/specs/docking.md` §3 owns the figure; §3.1 owns why it is that figure.
_Avoid_: Approach speed limit, docking speed

**Clearance grant**:
A station's time-boxed permission to enter, and a **precondition** rather than one of the checks. Crossing without a live one is a failed entry *and* turns the station hostile. Since §13.2 the grant **is** a berth reservation — it names the berth the ship will park in, it queues when no free berth fits, and it is spent when the ship crosses the aperture outward. `docs/specs/docking.md` §6 owns the protocol and its queued and denied replies; §13.2 owns the reservation.
_Avoid_: Docking permission flag, landing request

**Clearance queue**:
The station-local order of ships waiting for a fitting free **Berth**. The
oldest compatible request advances first; request time orders it and stable
**Carrier** identity breaks a tie, equally for the player and Traffic actors.
Its visible position is one-based and updates with the live queue.
_Avoid_: Occupancy count, player queue, NPC queue

**Transit lane**:
The one-ship path through a Station interior between its aperture and staging
point. A traversal is non-preemptive; the oldest ready arrival or launch goes
next, with a simultaneous launch first because it releases a Berth. A Traffic
arrival reserves it before leaving its Traffic hold. A cleared or launching
player goes before every carrier outside the aperture, and one already on its
way in stops and waits (#1672).

**A lane is not a Berth — and this entry no longer lists Berth under _Avoid_.**
That listing was read as a ban on the word, and a ban on the word forbids the one
distinction an interior is made of — which occupancy a ship is waiting for. The
body above names both in one breath, which is the honest way to keep them apart: a
launch releases a Berth, and a Traffic arrival reserves the lane before leaving its
hold. An _Avoid_ line that names a canonical term misfires on every correct use of
it — #365's first review round spent 54 findings on the word *berth* for exactly
this — so only words that are canonical nowhere belong here. `Clearance queue` and
`approach corridor` do; **Berth** does not, and neither does the `disable` that
#365's **Diversion** first listed beside its own aliases. **Berth** carries the
matching note about its own four senses of "pad".

**Station interior**:
What lies at a station's aperture, in one of two **presentations** decided by `aperture.kind` (#165). Computed in exactly one place, `src/station-interior.ts`. `src/station-interior-mesh.ts` draws the procedural stand-in and open decks, and installs the authored bay presentation through its builder seam: `src/interior-kit.ts` assembles it from `src/interior-layout.ts` placement; `docs/specs/docking.md` §13.1 owns the topology of both.
_Avoid_: Hangar, throat, docking bay corridor

**Bay**:
A **slot** role's interior — trade and shipyard: the enclosed, unpressurized volume *beyond* the aperture, a role-scaled room with a permanently clear central **transit lane** running from the open mouth to a **staging point**, and berths on its four walls. It has no door — the aperture frame and the name shield stay visible from every berth.
_Avoid_: Hangar, throat
"Throat" is an alias for this and for **Station interior** when it means the way into a station. An engine bell has a **throat** of its own — a nozzle's narrowest section, where `ship-mesh.ts`'s open bell (#203) starts its glow — and that is the rocket's word rather than a synonym for a bay. A reviewer flagging it there has found the English word.

**Landing pad**:
A **pad** role's interior — refinery and outpost: an open deck *at* the aperture plane with berths standing on it around a central landing lane, no enclosure, and an uncut hull behind it. Its volume runs **outward** from the deck to the staging point, so `endAxialKm === mouthAxialKm` and `interiorAxialSpanKm` is the one place that ordering lives. Ratified by the principal on #165, reversing §13.1's bay for those two roles.
_Avoid_: Touchdown deck, apron, exterior pad

**Berth**:
Where one ship parks in a station interior, addressed as **interior face × depth band** — deck, port wall, starboard wall or overhead; near or deep. In a bay the face is the wall the berth is bolted to; on a landing pad there is one surface, so the face is the *side of the landing lane* the berth stands on and every berth is in the `near` band, because a deck has no depth. Its **family** (open deck pad, wall-side berth, recessed service cradle) changes presentation and parked pose and never the docking interaction. It accepts a hull when its declared clear length, beam and height contain that hull's envelope; there is no S/M/L class. `docs/specs/docking.md` §13.2 owns the catalogue, the fit predicate and the allocation.
_Avoid_: Docking bay, landing pad
"Slot" and "pad" are not on the _Avoid_ line because the review check matches a word without its sense; used for where a ship parks, both are still aliases for **a berth**. **The scope note is the point of the entry, not a footnote to it**, and it has grown once already: the repo has had to correct one alias that read as banning an English word. "Slot" is an aperture kind — `aperture.kind === "slot"` is code. "Pad" now carries **four** senses that are not this one — a berth *family* (open deck pad), the surface a ship settles onto (`berth-pad`), since #165 an aperture kind and the interior presentation that goes with it (**Landing pad** above), and since #283 the **game controller**: `src/gamepad.ts`, `PadFrame`, `padIntents`, `docs/gamepad.md`. That fourth one arrived as a *copy* — the module is byte-identical to seekolous's and says "pad" throughout — so it could not have been renamed here even if the sense were worth renaming, and it is not: a controller is what every player calls a pad. Since #90 "slot" carries a **second** sense of its own: a **save slot** is one named save — `src/save-store.ts`, `CommanderCatalog.slots()`, `exportSlot`, and #89's D6, which ratified the word. It holds two records, `live` and `lastDocked`, and has nothing to do with where a ship parks. The player never sees the word: what a player sees of a save slot is a **Commander** (below). The first version of this sentence claimed the two senses "do not meet in any one file", and the change that introduced it refuted that six lines apart: `releaseBerth` and `saveDirty` sit in the same block of `main.ts`, because releasing a berth is exactly when a save stops describing a parked ship. They meet, and it does not matter — the disambiguation is the word beside it, and `saveSlot`, `exportSlot` and `SaveRecordKind` never read as a place to park. Since #619 "slot" has a **third** sense: a **vent slot** (`VENT_SLOTS`, `VentSlot`) names a thruster's place on a hull, one vocabulary across the roster (`flight-model.md` §3.4.1). It is never a berth and never an aperture. And **Carrier slot** above is a fourth: the row a carrier is filed under — a **Raider slot**, the relay's, one of a station's **Traffic roster** — with `raider-slots.ts` and `relay-slot.ts` named for it; a berth is where a ship parks, a Carrier slot is what its save row is filed under. The music has its own senses of both: `pad` is a synth voice (`VoiceKind`, #543) and a part of sustained chords in a score, and a **song slot** (`MUSIC_SONG_SLOTS`) is where the synth holds a loaded song. A reviewer flagging one of those has found the alias rule firing on an English word rather than on a synonym for a berth. <!-- glossary-ignore: slot, pad, landing pad -->

**Eject**:
The pilot launching the **escape pod**: the held `fly.eject` control (node
#703), refused docked and on the rails. It is a death, and the cheaper of the
two — the launch hull and its fittings come back, the hold and the pod do not
(#660 D2); any other death costs the ship for a stock courier (D6). Manual only:
a pod never fires itself (D4). A permadeath commander's eject ends the save as
any death of theirs does, so nothing comes back for them (§9). `death-cost.ts`
owns the cause, the warning's threshold and the **Wake**; `commanderAfterDeath`
in `holdings.ts` owns what each cause takes. `economy-trade.md` §9 is the spec.
_Avoid_: bail out, respawn (the pilot is not respawned; the launch is restored)

**Wake** (a death's):
What a death took — the cause, the hull, the tonnes aboard, the fittings lost
and the jobs failed — left in the pointer store by the death and taken by the
next boot, which says it once on the docked console's message line and the
Communications log (`DeathWake`, node #704). A notice, never a record.
Its optional `DestructionCause` names the fatal source using the hit notices'
names: gunfire, a missile's shooter, a ship or body collision, a failed dock,
or a star's heat. The sentence is built when shown; an eject has no destruction
cause, and an older or unreadable cause leaves the rest of the wake intact
(`src/death-cost.ts`, node #1410). It lives outside the save envelope.

**Commander**:
What the player sees of one **save slot**: a named save, with its galaxy seed and
its permadeath flag, listed, loaded, exported, imported, renamed and deleted in
the Commander overlay. Its name **is** the slot key. It is the whole save — both
of the slot's records — and not `CommanderRecord`, which is only the player half
of one `SaveEnvelope`. `docs/specs/persistent-world-state.md` §11 owns the
overlay and the active-Commander pointer. **Scope note:** `slot` and
`CommanderCatalog`'s `slots()`, `exportSlot`, `importSlot`, `renameSlot` and
`deleteSlot` are the storage layer's words for the same thing and stay as they
are; this entry governs what a player reads, not what the store calls its keys.
**Second sense (#564):** the right console's **Commander** tab is the pilot's
page — the three **Ladders** — and not the save slot. The two never meet on one
surface: the overlay is out of fiction, the tab is a cockpit wall, and the
tab's label names who the page is about.
**One guest (#604):** the overlay also asks, once, whether to download the
**Natural voice**, before its menu at boot. That answer is a settings row and
never part of a save; the overlay hosts the question because it is the screen a
player meets first, not because the voice belongs to a Commander.
_Avoid_: save game, save file
Player-facing text does not call it a profile.

**Ladder**:
One of three commander-global progressions — combat, trade and exploration —
each with nine **Rungs** (#183). Combat counts kill credit, trade realised
margin (sale less purchase basis, plus job pay), exploration first-time kinds
(first arrival in a system, first dock at a station). A ladder gates its own
hulls and equipment; jobs, prices and stations read none. Shown on the right
console's **Commander** page — a console tab, not the **Commander** overlay.
`src/ladder.ts` owns thresholds, names, gates and the trade ladder's purchase
basis (`LadderRecord.basis`, which the hold does not carry);
`src/kill-credit.ts` owns a kill's price.
_Avoid_: rating, rank (for the three together), XP

**Rung**:
A step on a **Ladder**, 0 (the start) to 8 (the top), each exactly twice the
credit of the one below (#562). Rungs have original names, never Elite's. A
rung never falls, and a gate blocks only new purchases, so an item owned below
its rung stays owned.
It is not a tier: that word is #26's hull tier.

**Banked credit**:
Ladder credit the save carries. Credit earned in flight — a kill, a first
arrival — is **unbanked** until the next dock banks it, and is lost with the
ship before that (#183 D7): a death restores the commander record as it last launched (`CommanderRecord`, #654, #660 D1) — except the ladders' `playedS`, which keeps the time flown before the death (#581) — and a save
taken in flight does not carry it. Trade credit is earned docked, so it banks
at once.
_Avoid_: XP
It is not a score: **Score** is the music's term.

**Failed entry**:
A crossing of the aperture plane that does not satisfy every check. It repels the ship, damages it, and keeps its clearance grant; unless it was a barge it does not turn the station hostile. Damage is quadratic in the closing speed above a floor, so a failed entry at the gate speed is survivable by design while one flown at the assist cap is not — "it costs you something, not everything" is a claim about the gate, not a guarantee at any speed. `docs/specs/docking.md` §2 owns the model.
_Avoid_: Crash, docking failure

**Operational consequence**:
A mechanically different later situation produced by an intervention and attributable through world evidence and a persistent record.
_Avoid_: Flavour text, global influence

**Jump**:
The act of moving between star systems (`docs/specs/galaxy-generation.md` §8),
built in #187. Three seconds of **wind-up** flown in normal flight — the window
§8 makes the pilot vulnerable inside, and the same seconds cruise's spool
borrows — then a **witchspace transition** that costs no sim time, then an
arrival 1 AU out on §7.4's **inbound bearing**. It spends the **hyperspace
tank** by the light year and leaves the cruise **drive charge** alone; the two
consumables are separate by `in-system-travel.md` §7. `src/hyperspace.ts` owns
the range gate, the cost and the wind-up; `src/sim.ts`'s `jumpWorldTo` owns what
it does to a `World`.
_Avoid_: Warp, hyperjump, hyperspace jump (as a verb), FTL
"Cruise" is the other superluminal regime and is *in-system*; calling either one
"warp" makes the pair unnameable.

**Hyperspace tank**:
The jump fuel, spent by distance and bought at any station's equipment screen
at `economy-trade.md` §6.1's 0.2 Cr per 0.1 LY, or filled by a fitted fuel
scoop on a cruise pass inside a star's skim band (#871 D2, built by #932). Its
capacity is the flown hull's `tankLy` plus every fitted fuel tank (#926); the
jump range is `tankLy` alone (#185 D1, #554), and the courier's is 7 LY. `galaxy.ts`'s `JUMP_RANGE_LY` is **not** a tank: it is the
galaxy's connectivity predicate, the reach at which every galaxy is connected.
Distinct from the **drive charge**, which is cruise's own reserve — the flown
hull's `chargeAu`, 12 AU on the courier — with free refills on docking.
_Avoid_: Fuel (unqualified), drive charge, energy (unqualified)

**Energy bank**:
A ship's shared combat reserve (`combat-model.md` §2): lasers spend it, and it
recharges the lower shield first, so weapon fire and recovery compete. It
regenerates on its own while the gun is idle and is never bought or refuelled.
`src/ship-condition.ts` owns its figures. Distinct from the **Hyperspace tank**
and the **drive charge**, which move the ship; the energy bank never does.
_Avoid_: Energy (unqualified), capacitor, power

**Hull temperature**:
How hot a hull is from starlight (#871 D3, built by #931), in units of the
**top**: ambient 0, the top 1. A star heats a hull inside its skim band —
2 R from its centre, R its radius — hardest at cruise's 1.05 R drop-out shell,
and the hull cools toward ambient everywhere, so it rises on a pass and falls
after it. The law is every hull's (#871 D4), but only the player's ship is
stepped today: no NPC carries a hull temperature (#931's scope, and
`scripts/measure-traffic-star-band.ts` finds no Traffic route in a band). Above the top the hull loses a share of its integrity each second;
the shields are not touched. It reads distance alone, so normal flight and
cruise heat alike, and it is not saved: a loaded game starts at ambient. The
glass shows it as `TEMP` while it is above ambient. #930's resolution holds
the approved figures; `src/ship-condition.ts` carries them.
Distinct from **laser heat**, the gun's own `heat` that locks it, and from
**Legal heat**, which is an offence score.
_Avoid_: Heat (unqualified), hull heat, overheat

**Witchspace**:
Where the ship is between two systems. It costs no sim time today: the clock
advances by the wind-up, which is flown, and by nothing else — so a jump does
not turn over #25's 30-minute market epoch and is not a way to wait a market
out. Misjumps and witchspace ambushes are reserved to #8. What is *drawn* is a
transition that straddles the cut (#195 D1, built by #532): through the
wind-up the sky crowds into a starbow and goes dark to one point ahead as the
ship escapes its light; the cut is a flash in the dark; the arrival rides a
bending tunnel out of that point before the new sky unfolds, with an
**arrival rift** behind the ship. What is drawn is a look rather than a
rendered place, and it adds no clock.
_Avoid_: Hyperspace (as a place), jump space

**Arrival rift**:
The world-anchored half of a jump's exit (#195 D2, built by #532): a ring of
light one hull reach behind the arriving ship, facing along its nose, that
opens with the new system's light and closes a few seconds later. It is the
ring a lens makes, and the sky behind it bends round it — **the player's rift
only** today, because the witchspace pass carries one lens. Owned by
`src/arrival-rift.ts`; #530's opening reuses it, and a **Hauler**'s jump
draws its ring at both ends, without the lens (`inter-system-traffic.md` §9).
Its full-strength radius is `ARRIVAL_RIFT.radiusReaches` times that hull's
`HULL_REACH_KM`, with no minimum radius. The player's and a **Hauler**'s rings
use this same law.
_Avoid_: portal, wormhole (as an object)

**The crossing**:
What a jump looks like to someone watching it happen (#1006), as against what
it feels like from inside it (**Witchspace**). Three beats on one clock keyed
to the instant the hull passes the ring's plane, not to when anyone docks: the
ring **tears open** with nothing in it, the hull **comes through the plane**
(or goes into it, departing) over the crossing's own second or two instead of
appearing and disappearing on the tick, and the ring **seals** — collapsing
toward a point with a flare, rather than fading out, because a fade carries no
answer to where the ship went. Its clock is `CROSSING` in
`src/witchspace-crossing.ts`, a leaf read by both the **Traffic authority**
that moves a **Hauler** and the **Game** that draws the ring, and by the
player's own clock for the flare and the seal; the player's exit keeps its own
**unfurl** and **unfold** ahead of the instant, and the crossing adds the flare
and the seal to that, not a second ring.
_Avoid_: warp effect, jump animation, instant appearance/disappearance

**Light shift**:
What the cruise sky does at speed (#537): the stars crowd toward the ship's
heading by the aberration law and take #532's **starbow** colours — blue-white
at the nose to gold and red at a ring about the frame's corner — with the light
astern dimmed. Drawn per star in the backdrop's shader about the heading, so it
follows the nose under head-look and in chase, and it moves or tints **no body,
marker or bracket**: those stay true, which is what keeps cruise flyable. Its β
is a display dial read off the same log-speed intensity as the streaks; the
fiction is superluminal and the look is not. Owned by `src/light-shift.ts`.
_Avoid_: warp tunnel, redshift (for the whole effect), Doppler effect (for the
colour, which is the starbow's ring rather than a literal shift)

**Galactic frame**:
Galaxy space — the coordinate system `galaxy.ts` places the 256 systems in, whose
reference plane is `y = 0` and whose centre is the cluster's density peak. Its
reference-plane normal has exactly one **named** author in `src/` —
`GALACTIC_NORMAL` in `src/galaxy-frame.ts`, which the chart reads rather than
restating — and one structural one, `GALAXY_FLATTENING_Q` in `galaxy.ts`, which
flattens onto that axis as a choice of component. A row ties the two.
`galaxy-generation.md` §2 owns the shape and §11 the frame.
_Avoid_: Galaxy space (as a type or constant name), universe frame, ecliptic

**System frame**:
A single system's own world frame — the one the ship flies in, the sim is written
in, and the renderer draws. Its reference plane is `z = 0`, the planets' orbital
plane, and `hud.ts`'s attitude reference calls its normal "up". Distinct from the
**Galactic frame**, which it has no fixed relation to: a system's planets and a
cluster 24 light years across are not coplanar by anything but coincidence.
_Avoid_: World space (unqualified), ecliptic

**Sky frame**:
The seeded rotation that carries the **Galactic frame** into one system's
**System frame**, so a direction in the cluster can be said as a place in a
particular pilot's sky. One per system, drawn from its own domain tag, isotropic
over rotations — what that buys and what it costs is §11's to say, including
that an isotropic draw rules nothing out. `src/galaxy-frame.ts` owns the
arithmetic; `galaxy-generation.md` §11 owns the ruling.
It is not an attitude: that word is the ship's own quaternion.

**Galactic pole**:
Where a **Sky frame** lands the cluster's reference-plane normal — the direction
"straight up out of the galaxy" looks like from this cockpit, and therefore the
axis any cluster structure is arranged about. Varies per system, by design.
_Avoid_: Zenith, galactic north (unqualified)

**Core bearing**:
The direction from here to the cluster's centre, in the observer's own sky. Worth
stating because it is the one bearing that carries information rather than light —
which is #100's measurement. §11 of `galaxy-generation.md` is where the rule is
written down once, and §12 is where the measured cone figures are — how much of a
sky's other systems a star near the rim puts inside a cone on the centre, against
what uniform spacing would — reprinted by `scripts/measure-sky-density.ts core`.
`coreBearing` in `src/galaxy-frame.ts`. The sky does not show it; the **Core
mark** on the glass does (`hud-and-scanner.md` §5.5, node #478).
_Avoid_: The way home, galactic down

**Core mark**:
The cockpit glass's mark for the **Core bearing** at the live system: a dot
between two brackets, labelled `CORE`, on screen only. An instrument rather than
a picture, because the sky withholds the core (node #478).
`hud-and-scanner.md` §5.5 owns it; `drawCoreMark` in `src/main.ts` draws it.

**Derived sky**:
The points that *are* systems — one for every other system in the galaxy, at its
true bearing through the observer's **Sky frame**, sized by how far away it is and
coloured by the class of the sun a pilot finds there. Rebuilt on every **witchspace
transition**, because it is a picture of where the player is standing. `systemField` in
`src/backdrop.ts`; `galaxy-generation.md` §12 owns the size law and the figures.
**Scope note, not an _Avoid_ line.** `StarField` is the buffer shape *both* layers
return — `systemField` and `faintField` hand back one apiece, and `main.ts` imports
the type — so a ban on the words would fire on every correct use of them, which is
the misfire §Language rules out by name. What is worth saying is the scope: since
#431 there are two point layers, so **"the star field" unqualified** and **"the
bright stars"** are both ambiguous, and the sentence should name which one.
Brightness is not what makes the derived sky real: the invented points are drawn
smaller, and the systems are systems, for two different reasons.

**Invented population**:
The scattered points behind the **derived sky** — a uniform scatter over the
sphere from the world seed, never rebuilt, and there because 255 systems is not a
night. Every one of them is drawn **smaller** than the smallest real star, which is
the ordering the counts make necessary — the invented population outnumbers the
derived one by an order of magnitude in every direction, so size is the only channel
in which the real layer can read as structure at all. Two things that sentence does
not do: it does not say the derived sky *is* legible, which is a question about a
picture and belongs to #433's sheet and the principal's yes; and it does not say no
invented point delivers more light than a real one, which is `size²` times a tint,
and the two layers' tints are not yet on one scale (§12, `grain` mode).
`faintField` and `FAINT_COUNT` in `src/backdrop.ts`; §12 says what that costs.
_Avoid_: Dust, filler. **Scope note, not a ban on "background"**: both populations
sit *in* the background layer, so the words "background stars" name whichever one
the sentence means and nothing is renamed here. What the sentence has to name is
which population — an invented point and a system are not interchangeable, and the
invariant between them is the reason.

**Chase orbit**:
The outside view's pose about the hull: a yaw about the ship's up axis and an
elevation above its horizontal plane, clamped at ±π/2, held across a view toggle
and recentred astern by `view.orbitCentre`. Photo mode freezes the simulation
while the locked pointer orbits and the wheel changes distance, from 0.25 to 8
times the normal rig; neither fires weapons. It is enabled by `view.photo`
(default F2) or the Photo mode button. Outside Photo mode, the mouse does not
manipulate the camera and keeps normal ship steering in both views; `1` and `3`
still swing it held. Fixed pointer gestures carry a Photo-mode scope in the
Controls registry while keeping their physical trigger identity.
`src/chase-orbit.ts` owns the
rig, the gesture and the pole behaviour (node #691); `tests/chase-orbit.test.ts`
holds them. The principal's ratified Photo-mode revision of #691 is in
`docs/specs/photo-mode.md` (2026-10-06).

**Postcard**:
A card the pilot makes of the current view: the frame drawn at one canonical size
(3:2, 1800 x 1200), full bleed, with a band carrying **The Far Between**, the
generated place and a galaxy-and-seed inscription. Made by the **Postcard screen**
(`system.postcard`, `src/postcard-panel.ts`) in one of three compositions —
*clear* (the cockpit eye, no cabin), *cockpit* and *exterior* — and saved to the
share sheet or a download; it never leaves the browser otherwise.
[Postcards from The Far Between](https://github.com/jcfischer/seelite/issues/406)
owns the contract. **Scope note, not a ban:** the word is also the product
direction's ordinary English for a picture a pilot keeps
(`product-and-website-direction.md`), which is this.

**Scene recipe**:
What a **Postcard** link carries in its URL **fragment**: schema and generator
versions, seed, galaxy, system, game time, viewpoint, orientation and composition —
for an *exterior* the **chase orbit**'s yaw and elevation — and nothing a
Commander owns. Schema 3 carries zoom distance when present; newly composed
cards without zoom use schema 2, introduced for elevation by node #691,
including clear and cockpit cards. Older schema-1-only readers refuse these
new links; this build reads schemas 1, 2 and 3. A received schema-1 link,
yaw alone, still opens at its own level framing. Opening one boots the **postcard viewer**, a
read-only page that rebuilds the view from the seeded baseline, runs no frame loop
and attaches no store. Sharing from the viewer composes a new link in this
build's writing schema; a schema-1 exterior becomes schema 2 with `elev=0`,
while its level framing remains the same. It is not a save and not a replay: the sender's stock
deficits, strikes and discoveries do not reach it, and a card of a pilot's own
hull rebuilds with the starting one. `src/postcard.ts` owns the spelling and the
strict parse; `tests/postcard.test.ts` holds both.
_Avoid_: Share code. **Scope note, not an _Avoid_ line:** "snapshot" is canonical
elsewhere — `persistent-world-state.md` calls the save's overlay a canonical
snapshot — so it is not banned here; a recipe is simply not one, and a sentence
that calls it one has confused the two.

**Sound cue**:
One thing the game asks the sound engine to play — a laser, an explosion, a
witchspace hum — as a member of the closed `Cue` union in `src/audio-cue.ts`,
which imports nothing. Pure steps return sound cues and `Game.play` is the one
dispatcher (#542 D3, built in #552). Distinct from a HUD cue (the course cue,
the next-action cue), which is drawn, not heard.
_Avoid_: Sound event, SFX call

**Bus**:
One of the sound engine's five gain stages — master, ship, combat, console,
music — each set by its own volume row; every sound cue plays through exactly
one (`CUE_BUS`), and master carries them all through the limiter (#542 D1).
Master at Off is the mute.
_Avoid_: Channel, mixer track — *as a name for a gain stage only*. An audio
buffer's channel (`getChannelData`, a mono context's one channel) is WebAudio's
own word and stays.

**Score**:
Music written as note data in TypeScript — a `Song` of named sections of typed
note events, with a tempo map, a lilt, and loop and resolve points — which the
music synth plays at runtime (#543 D2–D3, built in #560). Source, not an asset:
a score itself downloads and records nothing. A `sampler` part plays a
**Sample set**, the one recorded material the music may use (below). The types
live in `src/music-score.ts`, which imports nothing.
_Avoid_: Track, MIDI file, sequence

**Sample set** (music):
A folder of recorded instrument notes under `public/music-samples/`, played by
a score's `sampler` part — CC0 or CC BY, chosen by the principal by ear,
tracked in Git LFS (map #1's Constraints, 2026-10-06; node #737).
`scripts/fetch-music-samples.mjs` prepares one from its source, and its
`manifest.json` names every file's root, velocity layer, size and checksum.
`Music` fetches only the notes a loaded song plays.
_Avoid_: Soundfont, sample pack, library

**Version** (of the docking waltz):
The waltz re-arranged in another genre, one file in
`src/music-danube-variants/` exporting `VARIANT` — Strauss's notes from
`music-danube.ts`, on the waltz's contract (an intro, a loop, a `resolve` to a
cadence) so the director could play it where it plays the waltz (node #737).
Not a **voicing**: a voicing (`DANUBE_VOICINGS`) changes only the instruments;
a version may change the meter, the key, the harmony and the band.
_Avoid_: Remix, cover

**Stem**:
One part of a score, faded on its own while the song plays (`stem` in
`MusicCommand`). Two stems moved together are a crossfade between parts.
_Avoid_: track

**Quantum** (music):
Where a transport move lands: the playing song's next bar line (`"bar"`) or
the end of its section (`"section"`); with nothing playing, now. Distinct from
WebAudio's *render quantum*, the 128 frames `process()` renders at a time.

**Bed** (music):
The music that plays under a place: a star system's **flight bed**, one song
with a section per danger level, and the **station bed** while docked, in the
system's key and textured by the station's role (#548). Generated from the
system's theme; `src/music-generate.ts` writes both.
_Avoid_: Soundtrack, playlist, ambient track

**Danger level** (music):
The adaptive music's four states — calm, wary, threat, combat — read by
`dangerLevel` in `src/music-director.ts` from the encounter, fire, standing
and condition (#548 D4). Each names the flight bed's section the director
holds; a rise lands on the next bar, a fall waits a hold.
_Avoid_: Intensity, alert level, threat level — *threat* is one of the four.

**Theme** (music):
What a system's seed fixes about its music under `DOMAIN.MUSIC`: tonic, bright
mode, tempo and palette (`musicTheme`). A **variant** draws new notes inside
the same theme.

**Vent**:
One thruster on a hull: a slot, a position, a direction and a share of the
hull's `thrustMN`, in the hull frame (`flight-model.md` §3.1, §3.4). Every hull
names its vents from one slot vocabulary, `VENT_SLOTS` in `src/hull.ts`, so a
binding or a health factor means the same vent on every hull.
_Avoid_: Thruster bank, RCS jet — *as a name for one vent*.

**Translation pair** / **Attitude pair**:
The two vent families (#619, `flight-model.md` §3.2). A translation pair sits a
short arm either side of the centre of mass and strafes; an attitude pair sits
toward the extremities and turns the hull. Fired the same way a pair is pure
force, fired opposite it is a pure couple. Each pair stands where its lines of
action meet the hull's metal (§3.2.1).

**Demand**:
What an author — the pilot, the assist, the docking computer, a raider — asks
of an axis (`LinearDemand`, the stick to `stepAngular`). The sim composes
demands into vent firings, and nothing fires a vent another way (§3.6).
The composed vent levels are the **Firing table**, not a command.

**Firing table**:
How hard each vent fired in one step, 0…1 by slot (`VentLevels`). `stepFlight`
returns it; the flight sound reads it through `thrustShares`, and the plumes
(`vent-plumes.ts`) draw it.

**Hull step**:
One call that turns and moves a hull by its vents for one step: a stick and a
**Demand** go in; the hull's rates, attitude, motion, its **Firing table** and
the two **Saturation** flags come out. The attitude half runs first and its
push lands in the same step's velocity. In cruise only the attitude half is
flown, because cruise supplies its own translation. The pilot, the raider and
the scoop pilot each fly through it, and each makes its own stick — the pilot's
hands, the docking computer, the raider's `aimStick` — outside it
(`stepHull` in `src/sim.ts`, #646).
_Avoid_: Flight step — *that is `stepFlight`, the translation half only*.

**Saturation**:
A **Demand** the vents cannot meet in a step, read as two families: linear and
angular. The sim decides it (`HullStep.saturated`, which `stepHull` collapses
from `FlightStep.saturated` and `AngularStep.saturated`);
the saturation cue (`vent-cue.ts`) latches and pulses it, and nothing else
re-decides what saturated means (`flight-model.md` §3.8.1).
